-- 109: 연속 퀘스트 펼친 단계 카드에도 보상(메소·보상 아이템 앞 4개와 개수)을 돌려준다.
-- 2026-12-10 사용자 제보: 펼친 단계 카드(예: 제인·와일드보어 연속 퀘스트)에 보상 정보가 안 보임 — 103 의 catalog_quest_chain 이 EXP 만 돌려줬다.
-- 103 이후 실행. 표·자료는 바꾸지 않으며 여러 번 실행해도 같다. 실행 전 화면은 EXP 만 보인다.
begin;

do $$ begin
  if not exists (select 1 from catalog_import_private.completed_migrations where name = '103_quest_board_conditions') then
    raise exception '먼저 sql/103_quest_board_conditions.sql 을 실행해 주세요.';
  end if;
end $$;

-- 묶음 펼치기(103 + reward_meso·reward_count·rewards).
create or replace function public.catalog_quest_chain(p_root integer, p_character_id uuid default null, p_query text default '', p_level integer default null)
returns jsonb language sql stable security invoker set search_path='' as $$
 with q as (select btrim(coalesce(p_query,'')) raw, lower(regexp_replace(coalesce(p_query,''),'\s+','','g')) norm, case when p_level between 1 and 300 then p_level end lv,
   public.catalog_quest_character_jobs(p_character_id) ids)
 select coalesce(jsonb_agg(jsonb_build_object('source_id',t.source_id,'name',t.name,'min_level',t.min_level,'max_level',t.max_level,'region',t.region,
    'start_npc',t.start_npc,'jobs',to_jsonb(t.jobs),'reward_exp',t.reward_exp,'reward_meso',t.reward_meso,'reward_count',jsonb_array_length(t.reward_items),
    'rewards',(select coalesce(jsonb_agg(x),'[]') from (select x from jsonb_array_elements(t.reward_items) x limit 4) s),'condition_count',jsonb_array_length(t.conditions),'conditions',(select coalesce(jsonb_agg(x),'[]') from (select x from jsonb_array_elements(t.conditions) x limit 6) s),'step',m.step,'first',m.first_id=t.source_id,
    'done',exists(select 1 from public.character_catalog_quests c where p_character_id is not null and c.character_id=p_character_id and c.quest_source_id=t.source_id),
    'hit',public.catalog_quest_hit(t, q.raw, q.norm, q.lv),'ok',public.catalog_quest_for_job(t, q.ids)) order by m.step, t.min_level nulls last, t.source_id), '[]')
 from public.catalog_quest_chain_members m join public.catalog_quests t on t.source_id=m.source_id cross join q
 where m.root = p_root
$$;
revoke all on function public.catalog_quest_chain(integer,uuid,text,integer) from public;
grant execute on function public.catalog_quest_chain(integer,uuid,text,integer) to anon, authenticated;

insert into catalog_import_private.completed_migrations(name) values ('109_quest_chain_rewards') on conflict do nothing;
commit;
