-- 093: 아란 직업 추가 + 캐릭터 직업으로 깰 수 있는 퀘스트 세기(2026-12-07 사용자 요청·결정).
-- 사용자 [진술]: 모험가는 리엔·에레브 퀘스트를 못 깨고, 에레브는 시그너스만, 리엔은 아란만 깰 수 있다.
--   지역마다 퀘스트가 몇 개인지와 함께, 고른 캐릭터의 직업이 깰 수 있는 퀘스트 중 몇 개를 깼는지도 보여 준다.
-- - jobs 에 아란(전사 계열, 차수 없음) 추가.
-- - catalog_quest_job_ids(직업 id): 그 직업이 깰 수 있는 퀘스트 직업 번호(초보 직업 + 1차 + 자기 갈래 2~4차, 1차 직업은 갈래 전부). 모르는 직업은 null.
-- - catalog_quest_for_job(퀘스트, 번호): 퀘스트 직업 칸이 비면 모든 직업(단 에레브는 시그너스, 리엔은 아란만), 칸이 있으면 겹칠 때.
--   같은 규칙을 화면 가짜 DB(js/quest-job-filter.js)도 쓴다.
-- - catalog_quest_board: 인자 p_my_job(기본 true) 추가. 캐릭터를 골랐고 직업을 알면
--   · p_my_job=true: 그 직업이 깰 수 있는 퀘스트만 목록·묶음에 넣는다(묶음 개수도 그 퀘스트만).
--   · 지역 탭 개수(regions·done_regions)는 지금처럼 전체, job_regions·job_done_regions 는 직업 기준(검색어·레벨 적용).
--   · job_total·job_done: 검색어·레벨과 상관없이 그 직업이 깰 수 있는 퀘스트 전체와 그중 깬 수.
--   · 목록 행에 ok(묶음이면 그 안에 그 직업이 깰 수 있는 퀘스트가 하나라도 있는지).
-- - catalog_quest_chain: 퀘스트마다 ok 추가(인자 그대로).
-- - 어린 여제의 인사(20015) 시작 레벨 6 → 1(사용자 [진술]). 수집 자료를 다시 등록해도 사용자 값(manual-fixes)으로 1.
-- 092 다음에 실행. 같은 파일을 다시 실행해도 안전합니다.
begin;
select pg_advisory_xact_lock(20261207, 93);

-- 1) 아란
insert into public.jobs (id, family, rank, name, color, color_dark, sort_order)
values ('aran', '전사', null, '아란', '#dc2626', '#f87171', 67)
on conflict (id) do update set family = excluded.family, rank = excluded.rank, name = excluded.name,
  color = excluded.color, color_dark = excluded.color_dark, sort_order = excluded.sort_order
where (jobs.family, jobs.rank, jobs.name, jobs.color, jobs.color_dark, jobs.sort_order)
  is distinct from (excluded.family, excluded.rank, excluded.name, excluded.color, excluded.color_dark, excluded.sort_order);

-- 2) 직업 → 퀘스트 직업 번호
create or replace function public.catalog_quest_job_ids(p_job_id text) returns integer[]
language sql immutable set search_path = '' as $$
  with b(id, first_job, beginner, branches) as (values
    ('swordsman', 100, 0, '{110,120,130}'::integer[]), ('fighter', 100, 0, '{110}'), ('crusader', 100, 0, '{110}'), ('hero', 100, 0, '{110}'),
    ('page', 100, 0, '{120}'), ('knight', 100, 0, '{120}'), ('paladin', 100, 0, '{120}'),
    ('spearman', 100, 0, '{130}'), ('dragon-knight', 100, 0, '{130}'), ('dark-knight', 100, 0, '{130}'),
    ('magician', 200, 0, '{210,220,230}'), ('wizard-fp', 200, 0, '{210}'), ('mage-fp', 200, 0, '{210}'), ('archmage-fp', 200, 0, '{210}'),
    ('wizard-il', 200, 0, '{220}'), ('mage-il', 200, 0, '{220}'), ('archmage-il', 200, 0, '{220}'),
    ('cleric', 200, 0, '{230}'), ('priest', 200, 0, '{230}'), ('bishop', 200, 0, '{230}'),
    ('archer', 300, 0, '{310,320}'), ('hunter', 300, 0, '{310}'), ('ranger', 300, 0, '{310}'), ('bowmaster', 300, 0, '{310}'),
    ('crossbowman', 300, 0, '{320}'), ('sniper', 300, 0, '{320}'), ('marksman', 300, 0, '{320}'),
    ('rogue', 400, 0, '{410,420}'), ('assassin', 400, 0, '{410}'), ('hermit', 400, 0, '{410}'), ('night-lord', 400, 0, '{410}'),
    ('bandit', 400, 0, '{420}'), ('chief-bandit', 400, 0, '{420}'), ('shadower', 400, 0, '{420}'),
    ('pirate', 500, 0, '{510,520}'), ('infighter', 500, 0, '{510}'), ('buccaneer', 500, 0, '{510}'), ('viper', 500, 0, '{510}'),
    ('gunslinger', 500, 0, '{520}'), ('valkyrie', 500, 0, '{520}'), ('captain', 500, 0, '{520}'),
    ('soul-master', 1100, 1000, '{1110}'), ('flame-wizard', 1200, 1000, '{1210}'), ('wind-breaker', 1300, 1000, '{1310}'),
    ('night-walker', 1400, 1000, '{1410}'), ('striker', 1500, 1000, '{1510}'),
    ('battle-mage', 3200, 3000, '{3210}'), ('aran', 2100, 2000, '{2110}'))
  select (select array_agg(distinct x order by x) from (
            select b.beginner x union all select b.first_job union all select r + k from unnest(b.branches) r cross join generate_series(0, 2) k) s)
  from b where b.id = p_job_id
$$;
grant execute on function public.catalog_quest_job_ids(text) to anon, authenticated;

-- 3) 퀘스트를 이 직업 번호로 깰 수 있는지(번호가 null 이면 늘 true)
create or replace function public.catalog_quest_for_job(t public.catalog_quests, p_ids integer[])
returns boolean language sql stable set search_path = '' as $$
  select p_ids is null or case
    when cardinality(t.jobs) > 0 then t.jobs && p_ids
    when t.region = '에레브' then exists (select 1 from unnest(p_ids) j where j between 1000 and 1999)
    when t.region = '리엔' then exists (select 1 from unnest(p_ids) j where j between 2000 and 2199)
    else true end
$$;
grant execute on function public.catalog_quest_for_job(public.catalog_quests, integer[]) to anon, authenticated;

-- 3-1) 고른 캐릭터의 퀘스트 직업 번호. 본인 캐릭터일 때만(남의 캐릭터·비로그인은 null).
--      목록 함수는 비로그인도 부르는데 비로그인은 캐릭터 표를 읽을 권한이 없어, 이 함수만 권한을 높여 직업 칸 하나를 읽는다.
create or replace function public.catalog_quest_character_jobs(p_character_id uuid) returns integer[]
language sql stable security definer set search_path = '' as $$
  select public.catalog_quest_job_ids(c.job_id) from public.characters c
  where p_character_id is not null and c.id = p_character_id and c.user_id = auth.uid()
$$;
revoke all on function public.catalog_quest_character_jobs(uuid) from public;
grant execute on function public.catalog_quest_character_jobs(uuid) to anon, authenticated;

-- 4) 목록 함수(091 + 직업). 인자가 늘어 예전 것을 지우고 다시 만든다.
drop function if exists public.catalog_quest_board(text, text[], integer, integer, uuid, text);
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

-- 5) 묶음 펼치기(091 + 퀘스트마다 ok).
create or replace function public.catalog_quest_chain(p_root integer, p_character_id uuid default null, p_query text default '', p_level integer default null)
returns jsonb language sql stable security invoker set search_path='' as $$
 with q as (select btrim(coalesce(p_query,'')) raw, lower(regexp_replace(coalesce(p_query,''),'\s+','','g')) norm, case when p_level between 1 and 300 then p_level end lv,
   public.catalog_quest_character_jobs(p_character_id) ids)
 select coalesce(jsonb_agg(jsonb_build_object('source_id',t.source_id,'name',t.name,'min_level',t.min_level,'max_level',t.max_level,'region',t.region,
    'start_npc',t.start_npc,'jobs',to_jsonb(t.jobs),'reward_exp',t.reward_exp,'step',m.step,'first',m.first_id=t.source_id,
    'done',exists(select 1 from public.character_catalog_quests c where p_character_id is not null and c.character_id=p_character_id and c.quest_source_id=t.source_id),
    'hit',public.catalog_quest_hit(t, q.raw, q.norm, q.lv),'ok',public.catalog_quest_for_job(t, q.ids)) order by m.step, t.min_level nulls last, t.source_id), '[]')
 from public.catalog_quest_chain_members m join public.catalog_quests t on t.source_id=m.source_id cross join q
 where m.root = p_root
$$;
revoke all on function public.catalog_quest_chain(integer,uuid,text,integer) from public;
grant execute on function public.catalog_quest_chain(integer,uuid,text,integer) to anon, authenticated;

-- 6) 어린 여제의 인사(20015) 시작 레벨 1. 수집 자료를 다시 등록해도 사용자 값(manual-fixes.json)으로 1이 들어간다.
do $$
declare q public.catalog_quests; after public.catalog_quests; change_no bigint;
begin
  select * into q from public.catalog_quests where source_id = 20015 for update;
  if found and q.min_level is distinct from 1 then
    update public.catalog_quests set min_level = 1 where id = q.id returning * into after;
    insert into public.catalog_changes(entity_type, entity_id, entity_name, operation, changes, release_label)
    values ('quest', q.id, q.name, 'UPDATE', jsonb_build_object('min_level', jsonb_build_object('before', q.min_level, 'after', 1)), '어린 여제의 인사 시작 레벨(093)')
    returning id into change_no;
    insert into catalog_import_private.change_backups(change_id, table_name, old_row, new_row) values (change_no, 'catalog_quests', to_jsonb(q), to_jsonb(after));
    update public.catalog_revision set revision = revision + 1, updated_at = now() where singleton;
  end if;
end $$;

insert into catalog_import_private.completed_migrations(name) values ('093_quest_jobs_aran') on conflict do nothing;
commit;

-- 확인: 직업별로 깰 수 있는 퀘스트 수(전체 퀘스트 기준)
select j.id, j.name, (select count(*) from public.catalog_quests t where t.deleted_at is null and public.catalog_quest_for_job(t, public.catalog_quest_job_ids(j.id))) quests
from public.jobs j where j.id in ('hero', 'bishop', 'soul-master', 'aran', 'battle-mage') order by j.sort_order;
