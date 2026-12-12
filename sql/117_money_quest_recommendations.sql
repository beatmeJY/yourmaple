-- SQL077·079(삭제 표시)·058(검토 운영자 권한)·116 이후 전체 실행합니다. 재실행해도 운영자의 추천 선택·설명을 유지합니다.
begin;
select pg_advisory_xact_lock(20261028,43);
create table if not exists public.money_quest_recommendations (
  quest_source_id integer primary key references public.catalog_quests(source_id) on delete cascade,
  enabled boolean not null default true,
  note text not null default '' check(length(note)<=300),
  sort_order integer not null default 100 check(sort_order between 0 and 10000),
  revision integer not null default 1,
  updated_at timestamptz not null default now()
);
alter table public.money_quest_recommendations enable row level security;
revoke all on public.money_quest_recommendations from public, anon, authenticated;
grant all on public.money_quest_recommendations to service_role;
-- 공유 추천이므로 개인 user_id를 두지 않습니다. 직접 쓰기는 막고 권한 검사 RPC만 사용합니다.
create or replace function public.money_quest_recommendations_list(p_all boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if p_all and not coalesce(public.can_review_catalog(),false) then raise exception '검토 권한이 없습니다' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(to_jsonb(t) order by t.sort_order,t.min_level nulls last,t.quest_source_id) from (
   select r.*,q.name,q.min_level,q.max_level,q.region,q.start_npc,q.reward_items,q.reward_method,q.prerequisites
   from public.money_quest_recommendations r join public.catalog_quests q on q.source_id=r.quest_source_id
   where q.deleted_at is null and (r.enabled or p_all)
 ) t),'[]'::jsonb);
end $$;
create or replace function public.money_quest_recommendation_save(p_quest_source_id integer,p_enabled boolean,p_note text,p_sort_order integer,p_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare old public.money_quest_recommendations; result public.money_quest_recommendations;
begin
 if not coalesce(public.can_review_catalog(),false) then raise exception '검토 권한이 없습니다' using errcode='42501'; end if;
 if p_enabled is null or p_note is null or length(p_note)>300 or p_sort_order is null or p_sort_order not between 0 and 10000 or p_revision is null then
  raise exception '추천 설명·순서를 확인해 주세요' using errcode='22023'; end if;
 if not exists(select 1 from public.catalog_quests where source_id=p_quest_source_id and deleted_at is null) then
  raise exception '공개 퀘스트를 찾을 수 없습니다' using errcode='22023'; end if;
 select * into old from public.money_quest_recommendations where quest_source_id=p_quest_source_id for update;
 if found then
  if old.revision<>p_revision then raise exception '다른 화면에서 수정되었습니다. 다시 불러와 주세요' using errcode='40001'; end if;
  update public.money_quest_recommendations set enabled=p_enabled,note=btrim(p_note),sort_order=p_sort_order,revision=revision+1,updated_at=now()
  where quest_source_id=p_quest_source_id returning * into result;
 else
  if p_revision<>0 then raise exception '다른 화면에서 수정되었습니다. 다시 불러와 주세요' using errcode='40001'; end if;
  begin
   insert into public.money_quest_recommendations(quest_source_id,enabled,note,sort_order)
   values(p_quest_source_id,p_enabled,btrim(p_note),p_sort_order) returning * into result;
  exception when unique_violation then raise exception '다른 화면에서 추가되었습니다. 다시 불러와 주세요' using errcode='40001'; end;
 end if;
 return to_jsonb(result);
end $$;
revoke all on function public.money_quest_recommendations_list(boolean) from public;
grant execute on function public.money_quest_recommendations_list(boolean) to anon,authenticated;
revoke all on function public.money_quest_recommendation_save(integer,boolean,text,integer,integer) from public;
grant execute on function public.money_quest_recommendation_save(integer,boolean,text,integer,integer) to authenticated;
-- 기존 도감에서 번호와 이름이 모두 맞는 항목만 추천합니다(2026-12-12 Claude: 공략 글 조사·도감 보상 대조로 15개 추가, 모두 20개). 수익·소요 시간은 시세가 달라 임의 입력하지 않습니다.
insert into public.money_quest_recommendations(quest_source_id,note,sort_order)
select q.source_id,s.note,s.ord from (values
 (4913,'장갑 공격력 주문서 60%를 확정으로 줘요.',10,'수바니의 유산 - 발견'),
 (2010,'제인 연속 퀘스트의 시작. 무기 공격력 주문서 60% 중 무작위 1장.',15,'제인과 와일드보어'),
 (2013,'연금술사 제인의 마지막 단계. 장갑 공격력 주문서 60%·10% 중 무작위 1장.',20,'제인의 마지막 도전'),
 (3204,'장갑 공격력 주문서 60%·10% 중 무작위 1장(장공퀘2).',30,'에오스탑의 평화'),
 (3239,'신발 이동속도·점프력 주문서 10%·60% 중 무작위 1장.',40,'정비 부품의 행방'),
 (3091,'신발 이동속도·점프력 주문서 10%·60% 중 무작위 1장.',50,'바다의 풍경 : 크리엘의 제안'),
 (3203,'무기 공격력 주문서 60% 중 무작위 1장.',60,'에오스탑의 위협'),
 (2109,'커즈아이 99마리. 무기 공격력 주문서 60% 또는 물약 중 무작위.',70,'오염된 던전! <2-커즈아이>'),
 (2115,'커즈아이 999마리. 무기 100%·60%, 망토 60% 주문서 등 무작위.',80,'오염된 던전!! <2-커즈아이>'),
 (2095,'망토 힘·지력·민첩·행운 주문서 60% 중 골라서 1장.',90,'악어퇴치2'),
 (2027,'장갑 민첩 주문서 60%·10% 중 무작위 1장. 앞선 인형 수집과 재료비까지 함께 확인하세요.',100,'저주받은 인형 600개 모으기'),
 (2087,'이카루스의 망토(이속·점프·회피) 중 무작위 1개.',110,'이카루스와 하늘을 나는 약'),
 (2094,'직업별 무기 공격력 주문서 10% 중 무작위 1장.',120,'악어퇴치1'),
 (2119,'직업별 무기 공격력 주문서 10% 중 골라서 1장.',130,'유적 발굴단의 공고문'),
 (3414,'직업별 무기 공격력 주문서 10% 중 골라서 1장.',140,'제타 레티큘란의 역사'),
 (2001,'직업별 무기 공격력 주문서 10% 중 골라서 1장.',150,'''돼지와 함께 춤을''의 새집 짓기'),
 (3042,'공략 글 기준 무기 주문서 60% 무작위(도감 보상은 아직 비어 있음).',160,'새로운 세계로'),
 (3438,'공략 글 기준 전신 갑옷 민첩·지력·행운 주문서 10%·60% 무작위(도감 보상은 아직 비어 있음).',170,'어둠의 크리스탈 원석'),
 (8068,'무기 공격력·장갑 민첩 주문서 30% 중 무작위 1장.',180,'해방의 빛'),
 (2009,'투구 방어력 주문서 10%·60%·100% 중 무작위 1장.',190,'피아와 파란버섯')
) s(sid,note,ord,name) join public.catalog_quests q on q.source_id=s.sid and q.name=s.name and q.deleted_at is null
on conflict(quest_source_id) do nothing;
select r.quest_source_id,q.name,r.enabled,r.sort_order from public.money_quest_recommendations r join public.catalog_quests q on q.source_id=r.quest_source_id order by r.sort_order,r.quest_source_id;
commit;
