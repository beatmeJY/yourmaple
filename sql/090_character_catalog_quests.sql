-- 퀘스트 정보 캐릭터별 완료 체크·지역 묶음 보기(2026-12-07 사용자 요청).
-- - character_catalog_quests: 캐릭터가 깬 퀘스트(공용 퀘스트 번호 quest_source_id). 줄이 있으면 깬 것, 지우면 안 깬 것.
--   퀘스트 번호로 잇는 이유: 공용 퀘스트는 다시 등록해도 번호(source_id)가 그대로이고, 관리자가 퀘스트를 지워도 체크는 남겨 두었다가 되살리면 다시 보이게 하려고.
--   개인 데이터라 user_id + assign_user_id 트리거 + RLS(본인 행만), 본인 캐릭터에만 넣을 수 있다(030의 check_homework_character 와 같은 검사).
-- - catalog_quest_board: 퀘스트 목록(077 catalog_search_quests 와 같은 검색어·레벨 조건) + 여러 지역 고르기(p_regions, '' = 지역 없음)
--   + 고른 캐릭터의 완료 여부(done)·지역별 완료 개수·완료 거르기(p_status all/todo/done). 지역을 고르면 고른 지역 순서 → 레벨 순으로 돌려준다.
--   비로그인도 실행할 수 있다(완료 표는 RLS 로 0행이라 모두 안 깬 것으로 나온다).
-- 077·079 이후 실행(Codex의 맵 SQL 087~089와는 서로 상관없음). 같은 파일을 다시 실행해도 안전합니다(체크 기록은 그대로 남습니다).
begin;

create table if not exists public.character_catalog_quests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  character_id uuid not null references public.characters (id) on delete cascade,
  quest_source_id integer not null,
  completed_at timestamptz not null default now()
);
comment on table public.character_catalog_quests is '캐릭터별로 깬 공용 퀘스트(퀘스트 정보 화면 체크)';

alter table public.character_catalog_quests drop constraint if exists character_catalog_quests_source_check;
alter table public.character_catalog_quests add constraint character_catalog_quests_source_check check (quest_source_id > 0);
create unique index if not exists character_catalog_quests_character_quest_idx on public.character_catalog_quests (character_id, quest_source_id);
create index if not exists character_catalog_quests_user_idx on public.character_catalog_quests (user_id, character_id);

drop trigger if exists character_catalog_quests_assign_user_id on public.character_catalog_quests;
create trigger character_catalog_quests_assign_user_id
  before insert or update on public.character_catalog_quests
  for each row execute function public.assign_user_id();

-- 본인 캐릭터에만 체크할 수 있게 막는다.
create or replace function public.check_catalog_quest_character()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.characters c where c.id = new.character_id and c.user_id = new.user_id) then
    raise exception '본인 캐릭터에만 퀘스트를 체크할 수 있습니다.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.check_catalog_quest_character() from public, anon;
grant execute on function public.check_catalog_quest_character() to authenticated, service_role;

drop trigger if exists character_catalog_quests_check_character on public.character_catalog_quests;
create trigger character_catalog_quests_check_character
  before insert or update of character_id on public.character_catalog_quests
  for each row execute function public.check_catalog_quest_character();

alter table public.character_catalog_quests enable row level security;
revoke all on table public.character_catalog_quests from anon, authenticated;
-- anon 은 정책이 없어 0행만 보인다(목록 함수가 비로그인에서도 돌도록 읽기 권한만 준다).
grant select on table public.character_catalog_quests to anon;
grant select, insert, update, delete on table public.character_catalog_quests to authenticated;
grant all on table public.character_catalog_quests to service_role;

drop policy if exists character_catalog_quests_select_own on public.character_catalog_quests;
create policy character_catalog_quests_select_own on public.character_catalog_quests for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists character_catalog_quests_insert_own on public.character_catalog_quests;
create policy character_catalog_quests_insert_own on public.character_catalog_quests for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists character_catalog_quests_update_own on public.character_catalog_quests;
create policy character_catalog_quests_update_own on public.character_catalog_quests for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists character_catalog_quests_delete_own on public.character_catalog_quests;
create policy character_catalog_quests_delete_own on public.character_catalog_quests for delete to authenticated
  using ((select auth.uid()) = user_id);

-- 퀘스트 목록(지역 여러 개·완료 여부). p_regions 가 비면 모든 지역, '' 는 지역 없음.
create or replace function public.catalog_quest_board(p_query text default '', p_regions text[] default null, p_level integer default null,
  p_page integer default 0, p_character_id uuid default null, p_status text default 'all')
returns jsonb language sql stable security invoker set search_path='' as $$
 with q as (
  select btrim(coalesce(p_query,'')) raw, lower(regexp_replace(coalesce(p_query,''),'\s+','','g')) norm,
   case when cardinality(p_regions) > 0 then p_regions end regions,
   case when p_level between 1 and 300 then p_level end lv,
   case when p_status in ('todo','done') then p_status else 'all' end status
 ), matched as (
  select t.*, exists(select 1 from public.character_catalog_quests c where p_character_id is not null and c.character_id=p_character_id and c.quest_source_id=t.source_id) done
  from public.catalog_quests t, q
  where (q.norm='' or t.source_id::text=q.raw
    or strpos(lower(regexp_replace(t.name||' '||coalesce(t.start_npc->>'n','')||' '||coalesce(t.end_npc->>'n','')||' '||coalesce(t.region,''),'\s+','','g')), q.norm)>0
    or exists(select 1 from jsonb_array_elements(t.conditions||t.reward_items) x where strpos(lower(regexp_replace(coalesce(x->>'n',''),'\s+','','g')), q.norm)>0))
   and (q.lv is null or ((t.min_level is null or t.min_level<=q.lv) and (t.max_level is null or t.max_level>=q.lv)))
 ), filtered as (
  select m.* from matched m, q
  where (q.regions is null or coalesce(m.region,'') = any(q.regions))
    and (q.status='all' or (q.status='done')=m.done)
 ), page as (
  select f.*, row_number() over (order by (select array_position(q.regions, coalesce(f.region,'')) from q) nulls last,
     f.min_level nulls last, f.region nulls last, f.name, f.source_id) rn
  from filtered f order by rn
  limit 24 offset greatest(0, least(coalesce(p_page,0),10000))*24
 ) select jsonb_build_object(
  'rows', coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'source_id',p.source_id,'name',p.name,'min_level',p.min_level,'max_level',p.max_level,
     'jobs',to_jsonb(p.jobs),'reward_exp',p.reward_exp,'reward_meso',p.reward_meso,'region',p.region,'start_npc',p.start_npc,
     'condition_count',jsonb_array_length(p.conditions),'reward_count',jsonb_array_length(p.reward_items),
     'rewards',(select coalesce(jsonb_agg(x),'[]') from (select x from jsonb_array_elements(p.reward_items) x limit 4) s),
     'chain',cardinality(p.prerequisites)+cardinality(p.next_quests)>0,'done',p.done) order by p.rn) from page p),'[]'),
  'total', (select count(*) from filtered),
  'regions', coalesce((select jsonb_object_agg(coalesce(region,''), n) from (select region, count(*) n from matched group by region) s),'{}'),
  'done_regions', coalesce((select jsonb_object_agg(coalesce(region,''), n) from (select region, count(*) n from matched where done group by region) s),'{}'),
  'revision', (select revision from public.catalog_revision where singleton))
$$;
revoke all on function public.catalog_quest_board(text,text[],integer,integer,uuid,text) from public;
grant execute on function public.catalog_quest_board(text,text[],integer,integer,uuid,text) to anon, authenticated;

insert into catalog_import_private.completed_migrations(name) values('090_character_catalog_quests') on conflict do nothing;
commit;
