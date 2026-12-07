-- 퀘스트 정보 연속 퀘스트 묶기(2026-12-07 사용자 요청: 연속 퀘스트는 하나로 묶고 누르면 목록, 진행은 퀘스트마다 기록).
-- - catalog_quest_chain_members: 선행·다음 퀘스트로 이어진 퀘스트 묶음(2개 이상)마다 한 줄씩. root = 묶음 번호(묶음에서 가장 작은 퀘스트 번호),
--   first_id = 첫 퀘스트(묶음 안 선행이 없는 것 중 레벨 낮은 → 번호 작은 것), step = 몇 단계(묶음 안에서 앞 퀘스트를 거친 가장 긴 수), size = 묶음 크기.
--   지운 퀘스트는 빼고 만든다. 퀘스트 표가 바뀌면(등록·선행/다음·삭제·레벨) 문장 단위 트리거가 전체를 다시 만든다(1천여 개라 가볍다).
-- - catalog_quest_board(090과 같은 인자): 연속 퀘스트는 한 장(첫 퀘스트 기준)으로 돌려준다(사용자 결정).
--   · 지역: 묶음은 첫 퀘스트의 지역에만 나온다. 지역 탭 개수는 지금처럼 퀘스트 개수(묶음 안 퀘스트를 첫 퀘스트 지역으로 센다).
--   · 안 깬/깬: 안 깬 퀘스트가 하나라도 있으면 안 깬, 모두 깼을 때만 깬.
--   · 검색어·레벨: 묶음 안에 맞는 퀘스트가 하나라도 있으면 묶음을 보여 주고, 펼친 목록에서 맞는 퀘스트를 표시(hit)한다.
-- - catalog_quest_chain: 묶음을 펼칠 때 퀘스트 전부(단계 순서), 고른 캐릭터의 완료 여부, 검색어·레벨에 맞는지.
-- 090 이후 실행. 같은 파일을 다시 실행해도 안전합니다.
begin;
select pg_advisory_xact_lock(20261207, 91);

create table if not exists public.catalog_quest_chain_members (
  source_id integer primary key,
  root integer not null,
  first_id integer not null,
  step integer not null,
  size integer not null
);
create index if not exists catalog_quest_chain_members_root_idx on public.catalog_quest_chain_members (root);
alter table public.catalog_quest_chain_members enable row level security;
drop policy if exists catalog_read on public.catalog_quest_chain_members;
create policy catalog_read on public.catalog_quest_chain_members for select to anon, authenticated using (true);
revoke all on public.catalog_quest_chain_members from anon, authenticated;
grant select on public.catalog_quest_chain_members to anon, authenticated;

-- 묶음 계산용 작업 표(비공개). 임시 표(on commit drop)는 SQL Editor 자동 커밋 실행에서 사라질 수 있어 일반 표로 둔다.
create table if not exists catalog_import_private.quest_chain_work (
  source_id integer primary key,
  label integer not null,
  step integer not null default 0
);
create table if not exists catalog_import_private.quest_chain_edges (a integer not null, b integer not null);
create table if not exists catalog_import_private.quest_chain_fresh (source_id integer primary key, root integer, first_id integer, step integer, size integer);

-- 묶음을 다시 만든다. 선행(prerequisites)과 다음(next_quests)을 모두 이음으로 보고(자기 자신·지운 퀘스트 제외), 이어진 것끼리 한 묶음.
create or replace function public.catalog_quest_chains_rebuild() returns void language plpgsql security definer set search_path = '' as $$
declare changed integer; rounds integer := 0; total integer;
begin
  perform pg_advisory_xact_lock(20261207, 92);
  delete from catalog_import_private.quest_chain_work;
  delete from catalog_import_private.quest_chain_edges;
  insert into catalog_import_private.quest_chain_edges(a, b)
  select distinct e.a, e.b from (
    select p.n a, q.source_id b from public.catalog_quests q cross join unnest(q.prerequisites) p(n) where q.deleted_at is null
    union all
    select q.source_id, n.n from public.catalog_quests q cross join unnest(q.next_quests) n(n) where q.deleted_at is null
  ) e
  join public.catalog_quests x on x.source_id = e.a and x.deleted_at is null
  join public.catalog_quests y on y.source_id = e.b and y.deleted_at is null
  where e.a <> e.b;

  insert into catalog_import_private.quest_chain_work(source_id, label)
  select v, v from (select a v from catalog_import_private.quest_chain_edges union select b from catalog_import_private.quest_chain_edges) s;
  select count(*) into total from catalog_import_private.quest_chain_work;

  -- 이어진 것끼리 가장 작은 번호로 이름표를 맞춘다.
  loop
    update catalog_import_private.quest_chain_work w set label = s.m
    from (select x.source_id, min(y.label) m
          from catalog_import_private.quest_chain_work x
          join (select a s, b t from catalog_import_private.quest_chain_edges union all select b, a from catalog_import_private.quest_chain_edges) e on e.s = x.source_id
          join catalog_import_private.quest_chain_work y on y.source_id = e.t
          group by x.source_id) s
    where s.source_id = w.source_id and s.m < w.label;
    get diagnostics changed = row_count;
    rounds := rounds + 1;
    exit when changed = 0 or rounds > total + 1;
  end loop;

  -- 단계: 앞 퀘스트 단계 + 1 중 가장 큰 값(돌고 도는 이음이 있으면 퀘스트 수에서 멈춘다).
  rounds := 0;
  loop
    update catalog_import_private.quest_chain_work w set step = s.m
    from (select e.b, max(x.step) + 1 m from catalog_import_private.quest_chain_edges e join catalog_import_private.quest_chain_work x on x.source_id = e.a group by e.b) s
    where s.b = w.source_id and s.m > w.step and s.m <= total;
    get diagnostics changed = row_count;
    rounds := rounds + 1;
    exit when changed = 0 or rounds > total + 1;
  end loop;

  delete from catalog_import_private.quest_chain_fresh;
  insert into catalog_import_private.quest_chain_fresh
  select w.source_id, w.label,
    (select f.source_id from catalog_import_private.quest_chain_work f join public.catalog_quests t on t.source_id = f.source_id
      where f.label = w.label order by f.step, t.min_level nulls last, f.source_id limit 1),
    w.step, count(*) over (partition by w.label)
  from catalog_import_private.quest_chain_work w;

  delete from public.catalog_quest_chain_members m where not exists (select 1 from catalog_import_private.quest_chain_fresh f where f.source_id = m.source_id);
  insert into public.catalog_quest_chain_members(source_id, root, first_id, step, size)
  select source_id, root, first_id, step, size from catalog_import_private.quest_chain_fresh
  on conflict (source_id) do update set root = excluded.root, first_id = excluded.first_id, step = excluded.step, size = excluded.size
  where (catalog_quest_chain_members.root, catalog_quest_chain_members.first_id, catalog_quest_chain_members.step, catalog_quest_chain_members.size)
    is distinct from (excluded.root, excluded.first_id, excluded.step, excluded.size);
end $$;
revoke all on function public.catalog_quest_chains_rebuild() from public, anon, authenticated;

create or replace function public.catalog_quest_chains_refresh() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.catalog_quest_chains_rebuild();
  return null;
end $$;
revoke all on function public.catalog_quest_chains_refresh() from public, anon, authenticated;

drop trigger if exists catalog_quests_chains on public.catalog_quests;
create trigger catalog_quests_chains after insert or delete or update of prerequisites, next_quests, deleted_at, min_level, source_id
  on public.catalog_quests for each statement execute function public.catalog_quest_chains_refresh();

-- 검색어·레벨에 맞는지(077 목록 함수와 같은 규칙).
create or replace function public.catalog_quest_hit(t public.catalog_quests, p_raw text, p_norm text, p_level integer)
returns boolean language sql stable set search_path = '' as $$
  select (p_norm = '' or t.source_id::text = p_raw
      or strpos(lower(regexp_replace(t.name||' '||coalesce(t.start_npc->>'n','')||' '||coalesce(t.end_npc->>'n','')||' '||coalesce(t.region,''),'\s+','','g')), p_norm) > 0
      or exists (select 1 from jsonb_array_elements(t.conditions||t.reward_items) x where strpos(lower(regexp_replace(coalesce(x->>'n',''),'\s+','','g')), p_norm) > 0))
    and (p_level is null or ((t.min_level is null or t.min_level <= p_level) and (t.max_level is null or t.max_level >= p_level)))
$$;
grant execute on function public.catalog_quest_hit(public.catalog_quests, text, text, integer) to anon, authenticated;

create or replace function public.catalog_quest_board(p_query text default '', p_regions text[] default null, p_level integer default null,
  p_page integer default 0, p_character_id uuid default null, p_status text default 'all')
returns jsonb language sql stable security invoker set search_path='' as $$
 with q as (
  select btrim(coalesce(p_query,'')) raw, lower(regexp_replace(coalesce(p_query,''),'\s+','','g')) norm,
   case when cardinality(p_regions) > 0 then p_regions end regions,
   case when p_level between 1 and 300 then p_level end lv,
   case when p_status in ('todo','done') then p_status else 'all' end status
 ), base as (
  select t.source_id, t.min_level, coalesce(m.root, t.source_id) grp, m.first_id, coalesce(m.step, 0) step,
   exists(select 1 from public.character_catalog_quests c where p_character_id is not null and c.character_id=p_character_id and c.quest_source_id=t.source_id) done,
   public.catalog_quest_hit(t, q.raw, q.norm, q.lv) hit
  from public.catalog_quests t cross join q left join public.catalog_quest_chain_members m on m.source_id=t.source_id
 ), grouped as (
  select b.grp, count(*) n, count(*) filter (where b.done) done_n, count(*) filter (where b.hit) hit_n, count(*) filter (where b.hit and b.done) hit_done,
   min(b.min_level) lo, max(b.min_level) hi, max(b.first_id) first_id, bool_or(b.first_id is not null) chained
  from base b group by b.grp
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
     'chain',cardinality(t.prerequisites)+cardinality(t.next_quests)>0,'done',p.done_n = p.n)
     || case when p.chained then jsonb_build_object('chain_root',p.grp,'chain_size',p.n,'chain_done',p.done_n,'chain_hits',p.hit_n,'chain_hit_done',p.hit_done,
       'chain_levels',jsonb_build_array(p.lo,p.hi),
       'next',(select jsonb_build_object('source_id',x.source_id,'name',x.name,'min_level',x.min_level,'region',x.region)
               from base b join public.catalog_quests x on x.source_id=b.source_id where b.grp=p.grp and not b.done
               order by b.step, b.min_level nulls last, b.source_id limit 1)) else '{}'::jsonb end
     order by p.rn) from page p join public.catalog_quests t on t.source_id=p.f_sid),'[]'),
  'total', (select count(*) from filtered),
  'regions', coalesce((select jsonb_object_agg(shown_region, n) from (select shown_region, sum(hit_n) n from items group by shown_region) s),'{}'),
  'done_regions', coalesce((select jsonb_object_agg(shown_region, n) from (select shown_region, sum(hit_done) n from items group by shown_region having sum(hit_done) > 0) s),'{}'),
  'revision', (select revision from public.catalog_revision where singleton))
$$;
revoke all on function public.catalog_quest_board(text,text[],integer,integer,uuid,text) from public;
grant execute on function public.catalog_quest_board(text,text[],integer,integer,uuid,text) to anon, authenticated;

-- 묶음 펼치기: 단계 → 레벨 → 번호 순서.
create or replace function public.catalog_quest_chain(p_root integer, p_character_id uuid default null, p_query text default '', p_level integer default null)
returns jsonb language sql stable security invoker set search_path='' as $$
 with q as (select btrim(coalesce(p_query,'')) raw, lower(regexp_replace(coalesce(p_query,''),'\s+','','g')) norm, case when p_level between 1 and 300 then p_level end lv)
 select coalesce(jsonb_agg(jsonb_build_object('source_id',t.source_id,'name',t.name,'min_level',t.min_level,'max_level',t.max_level,'region',t.region,
    'start_npc',t.start_npc,'jobs',to_jsonb(t.jobs),'reward_exp',t.reward_exp,'step',m.step,'first',m.first_id=t.source_id,
    'done',exists(select 1 from public.character_catalog_quests c where p_character_id is not null and c.character_id=p_character_id and c.quest_source_id=t.source_id),
    'hit',public.catalog_quest_hit(t, q.raw, q.norm, q.lv)) order by m.step, t.min_level nulls last, t.source_id), '[]')
 from public.catalog_quest_chain_members m join public.catalog_quests t on t.source_id=m.source_id cross join q
 where m.root = p_root
$$;
revoke all on function public.catalog_quest_chain(integer,uuid,text,integer) from public;
grant execute on function public.catalog_quest_chain(integer,uuid,text,integer) to anon, authenticated;

select public.catalog_quest_chains_rebuild();

insert into catalog_import_private.completed_migrations(name) values('091_catalog_quest_chains') on conflict do nothing;
commit;

-- 확인: 묶음 수와 가장 큰 묶음
select count(distinct root) chains, count(*) chained_quests, max(size) biggest from public.catalog_quest_chain_members;
