-- 103: 퀘스트 목록·연속 퀘스트 펼침에 완료 조건(모을 아이템·잡을 몬스터와 개수)을 함께 돌려준다.
-- 2026-12-09 사용자 요청: 목록 줄에서 필요한 재료·처치 수를 그림과 숫자로 보고, 마우스를 올리면 정보와 숫자를 보이게.
-- 093 의 catalog_quest_board·catalog_quest_chain 을 그대로 두고 'conditions'(앞 6개, 077 형식 {i|m, c, n, v})만 더했다.
-- 093 이후 실행. 표·자료는 바꾸지 않으며 여러 번 실행해도 같다. 실행 전 화면은 예전처럼 "조건 n" 칸만 보인다.
begin;

do $$ begin
  if not exists (select 1 from catalog_import_private.completed_migrations where name = '093_quest_jobs_aran') then
    raise exception '먼저 sql/093_quest_jobs_aran.sql 을 실행해 주세요.';
  end if;
end $$;

-- 1) 목록(093 + conditions).
create or replace function public.catalog_quest_board(p_query text default '', p_regions text[] default null, p_level integer default null,
  p_page integer default 0, p_character_id uuid default null, p_status text default 'all', p_my_job boolean default true)
returns jsonb language sql stable security invoker set search_path='' as $$
 with q as (
  select btrim(coalesce(p_query,'')) raw, lower(regexp_replace(coalesce(p_query,''),'\s+','','g')) norm,
   case when cardinality(p_regions) > 0 then p_regions end regions,
   case when p_level between 1 and 300 then p_level end lv,
   case when p_status in ('todo','done') then p_status else 'all' end status,
   public.catalog_quest_character_jobs(p_character_id) ids
 ), base as (
  select t.source_id, t.min_level, coalesce(m.root, t.source_id) grp, m.first_id, coalesce(m.step, 0) step, coalesce(s.region,'') shown_region,
   exists(select 1 from public.character_catalog_quests c where p_character_id is not null and c.character_id=p_character_id and c.quest_source_id=t.source_id) done,
   public.catalog_quest_hit(t, q.raw, q.norm, q.lv) hit,
   public.catalog_quest_for_job(t, q.ids) ok
  from public.catalog_quests t cross join q
  left join public.catalog_quest_chain_members m on m.source_id=t.source_id
  left join public.catalog_quests s on s.source_id = coalesce(m.first_id, t.source_id)
 ), shown as (
  -- 목록에 넣을 퀘스트: 직업을 알고 p_my_job 이면 그 직업이 깰 수 있는 것만.
  select b.* from base b, q where not (coalesce(p_my_job, true) and q.ids is not null) or b.ok
 ), grouped as (
  select b.grp, count(*) n, count(*) filter (where b.done) done_n, count(*) filter (where b.hit) hit_n, count(*) filter (where b.hit and b.done) hit_done,
   min(b.min_level) lo, max(b.min_level) hi, max(b.first_id) first_id, bool_or(b.first_id is not null) chained, bool_or(b.ok) ok
  from shown b group by b.grp
 ), items as (
  select g.*, f.source_id f_sid, f.name f_name, f.min_level f_level, coalesce(f.region,'') shown_region
  from grouped g join public.catalog_quests f on f.source_id = coalesce(g.first_id, g.grp)
  where g.hit_n > 0
 ), filtered as (
  select i.* from items i, q
  where (q.regions is null or i.shown_region = any(q.regions))
    and (q.status='all' or (q.status='done' and i.done_n = i.n) or (q.status='todo' and i.done_n < i.n))
 ), page as (
  select f.*, row_number() over (order by (select array_position(q.regions, f.shown_region) from q) nulls last,
     f.f_level nulls last, f.shown_region, f.f_name, f.f_sid) rn
  from filtered f order by rn
  limit 24 offset greatest(0, least(coalesce(p_page,0),10000))*24
 ) select jsonb_build_object(
  'rows', coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'source_id',t.source_id,'name',t.name,'min_level',t.min_level,'max_level',t.max_level,
     'jobs',to_jsonb(t.jobs),'reward_exp',t.reward_exp,'reward_meso',t.reward_meso,'region',t.region,'start_npc',t.start_npc,
     'condition_count',jsonb_array_length(t.conditions),'reward_count',jsonb_array_length(t.reward_items),
     'conditions',(select coalesce(jsonb_agg(x),'[]') from (select x from jsonb_array_elements(t.conditions) x limit 6) s),
     'rewards',(select coalesce(jsonb_agg(x),'[]') from (select x from jsonb_array_elements(t.reward_items) x limit 4) s),
     'chain',cardinality(t.prerequisites)+cardinality(t.next_quests)>0,'done',p.done_n = p.n,'ok',p.ok)
     || case when p.chained then jsonb_build_object('chain_root',p.grp,'chain_size',p.n,'chain_done',p.done_n,'chain_hits',p.hit_n,'chain_hit_done',p.hit_done,
       'chain_levels',jsonb_build_array(p.lo,p.hi),
       'next',(select jsonb_build_object('source_id',x.source_id,'name',x.name,'min_level',x.min_level,'region',x.region)
               from shown b join public.catalog_quests x on x.source_id=b.source_id where b.grp=p.grp and not b.done
               order by b.step, b.min_level nulls last, b.source_id limit 1)) else '{}'::jsonb end
     order by p.rn) from page p join public.catalog_quests t on t.source_id=p.f_sid),'[]'),
  'total', (select count(*) from filtered),
  'regions', coalesce((select jsonb_object_agg(shown_region, n) from (select shown_region, count(*) n from base where hit group by shown_region) s),'{}'),
  'done_regions', coalesce((select jsonb_object_agg(shown_region, n) from (select shown_region, count(*) n from base where hit and done group by shown_region) s),'{}'),
  'job_known', (select ids is not null from q),
  'job_regions', case when (select ids is not null from q) then coalesce((select jsonb_object_agg(shown_region, n) from (select shown_region, count(*) n from base where hit and ok group by shown_region) s),'{}') end,
  'job_done_regions', case when (select ids is not null from q) then coalesce((select jsonb_object_agg(shown_region, n) from (select shown_region, count(*) n from base where hit and ok and done group by shown_region) s),'{}') end,
  'job_total', case when (select ids is not null from q) then (select count(*) from base where ok) end,
  'job_done', case when (select ids is not null from q) then (select count(*) from base where ok and done) end,
  'revision', (select revision from public.catalog_revision where singleton))
$$;
revoke all on function public.catalog_quest_board(text,text[],integer,integer,uuid,text,boolean) from public;
grant execute on function public.catalog_quest_board(text,text[],integer,integer,uuid,text,boolean) to anon, authenticated;

-- 2) 묶음 펼치기(093 + condition_count·conditions).
create or replace function public.catalog_quest_chain(p_root integer, p_character_id uuid default null, p_query text default '', p_level integer default null)
returns jsonb language sql stable security invoker set search_path='' as $$
 with q as (select btrim(coalesce(p_query,'')) raw, lower(regexp_replace(coalesce(p_query,''),'\s+','','g')) norm, case when p_level between 1 and 300 then p_level end lv,
   public.catalog_quest_character_jobs(p_character_id) ids)
 select coalesce(jsonb_agg(jsonb_build_object('source_id',t.source_id,'name',t.name,'min_level',t.min_level,'max_level',t.max_level,'region',t.region,
    'start_npc',t.start_npc,'jobs',to_jsonb(t.jobs),'reward_exp',t.reward_exp,'condition_count',jsonb_array_length(t.conditions),'conditions',(select coalesce(jsonb_agg(x),'[]') from (select x from jsonb_array_elements(t.conditions) x limit 6) s),'step',m.step,'first',m.first_id=t.source_id,
    'done',exists(select 1 from public.character_catalog_quests c where p_character_id is not null and c.character_id=p_character_id and c.quest_source_id=t.source_id),
    'hit',public.catalog_quest_hit(t, q.raw, q.norm, q.lv),'ok',public.catalog_quest_for_job(t, q.ids)) order by m.step, t.min_level nulls last, t.source_id), '[]')
 from public.catalog_quest_chain_members m join public.catalog_quests t on t.source_id=m.source_id cross join q
 where m.root = p_root
$$;
revoke all on function public.catalog_quest_chain(integer,uuid,text,integer) from public;
grant execute on function public.catalog_quest_chain(integer,uuid,text,integer) to anon, authenticated;

insert into catalog_import_private.completed_migrations(name) values ('103_quest_board_conditions') on conflict do nothing;
commit;
