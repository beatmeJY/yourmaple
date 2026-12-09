-- NPC 정보(2026-12-09 사용자 우선순위 1번, PLAN yourmaple:map-npcs).
--   catalog_npcs: NPC 번호·이름·그림 버전(공용 기준 정보: 비로그인 포함 읽기만, 쓰기는 SQL Editor 운영자).
--   catalog_maps.npcs: 맵 위 NPC 자리 [{id NPC 번호, x, y}] — 좌표는 몬스터 등장 위치(spawns)와 같은 게임 좌표.
--   목록(catalog_search_npcs)·상세(catalog_npc_detail)·맵 상세(catalog_map_detail)에 NPC를 붙인다.
-- 실행 순서: 076·077·079(퀘스트 삭제 칸) 다음 이 파일 → 비공개 도구가 만든 data/local/map-collect2/npcs.sql.
-- 이 파일만 실행하면 퀘스트의 시작·완료 NPC 이름만 들어가고, 맵 위 NPC 자리는 npcs.sql 이 채운다.
-- 다시 실행해도 안전하다(표·칸은 if not exists, 함수는 create or replace).
begin;

create table if not exists public.catalog_npcs (
  id uuid primary key default gen_random_uuid(),
  source_id integer not null unique,
  name text not null,
  image_v text,
  name_source text not null default 'collected',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.catalog_npcs drop constraint if exists catalog_npcs_name_check;
alter table public.catalog_npcs add constraint catalog_npcs_name_check check (btrim(name)<>'' and length(name)<=100 and source_id>0);
alter table public.catalog_npcs drop constraint if exists catalog_npcs_image_v_check;
alter table public.catalog_npcs add constraint catalog_npcs_image_v_check check (image_v is null or image_v ~ '^[a-z]{3}/[0-9]{1,4}$');
alter table public.catalog_npcs drop constraint if exists catalog_npcs_name_source_check;
alter table public.catalog_npcs add constraint catalog_npcs_name_source_check check (name_source in ('collected','operator'));

drop trigger if exists catalog_npcs_touch on public.catalog_npcs;
create trigger catalog_npcs_touch before update on public.catalog_npcs for each row
 when (old.* is distinct from new.*) execute function public.catalog_maps_touch();

alter table public.catalog_maps add column if not exists npcs jsonb not null default '[]';
alter table public.catalog_maps drop constraint if exists catalog_maps_npcs_check;
alter table public.catalog_maps add constraint catalog_maps_npcs_check check (jsonb_typeof(npcs)='array');

alter table public.catalog_npcs enable row level security;
drop policy if exists catalog_read on public.catalog_npcs;
create policy catalog_read on public.catalog_npcs for select to anon, authenticated using (true);
revoke all on public.catalog_npcs from anon, authenticated;
grant select on public.catalog_npcs to anon, authenticated;

-- 퀘스트의 시작·완료 NPC를 NPC 표에 넣는다(이미 있으면 그대로). npcs.sql 끝에서도 다시 부른다.
create or replace function catalog_import_private.sync_quest_npcs() returns integer
language plpgsql security definer set search_path='' as $$
declare added integer;
begin
 insert into public.catalog_npcs(source_id, name, image_v)
 select distinct on (nid) nid, nm, case when v ~ '^[a-z]{3}/[0-9]{1,4}$' then v end
 from (
  select (n->>'id')::integer nid, btrim(n->>'n') nm, lower(n->>'v') v
  from public.catalog_quests q cross join lateral (values (q.start_npc), (q.end_npc)) x(n)
  where q.deleted_at is null and n is not null and coalesce(n->>'id','') ~ '^[0-9]{1,9}$' and btrim(coalesce(n->>'n',''))<>''
 ) s where nid>0 and length(nm)<=100
 order by nid
 on conflict (source_id) do nothing;
 get diagnostics added = row_count;
 return added;
end $$;
revoke all on function catalog_import_private.sync_quest_npcs() from public, anon, authenticated;

-- 맵 상세: 076과 같고 'npcs'(맵 위 NPC 자리·이름·그 NPC가 시작하는 퀘스트 수)만 더했다.
create or replace function public.catalog_map_detail(p_id uuid default null, p_source_id integer default null)
returns jsonb language sql stable security invoker set search_path='' as $$
 with m as (select * from public.catalog_maps where id=p_id or (p_id is null and source_id=p_source_id) limit 1)
 select case when not exists(select 1 from m) then null else jsonb_build_object(
  'map', (select jsonb_build_object('id',id,'source_id',source_id,'name',name,'street_name',street_name,'name_en',name_en,'street_name_en',street_name_en,
          'name_source',name_source,'in_old_version',in_old_version,'version',md5(extract(epoch from updated_at)::text)) from m),
  'monsters', coalesce((select jsonb_agg(jsonb_build_object('id',mo.id,'name',mo.name,'level',mo.level,'hp',mo.hp,'exp',mo.exp,'source_id',mo.source_id,'image_url',mo.image_url,'image_fallback_url',(select l.image_url from public.catalog_monsters l where l.id=mo.image_link_monster_id),'source',c.source,'max_count',c.max_count)
          order by mo.level, mo.name) from m join public.catalog_map_monsters c on c.map_id=m.id join public.catalog_monsters mo on mo.id=c.monster_id and mo.deleted_at is null),'[]'),
  'minimap', (select minimap from m),
  'render', (select render from m),
  'portals', coalesce((select jsonb_agg(p.value || jsonb_build_object('to_name',t.name,'to_street',t.street_name) order by p.ord)
          from m, jsonb_array_elements(m.portals) with ordinality p(value,ord)
          join public.catalog_maps t on t.source_id=(p.value->>'to')::integer),'[]'),
  'spawns', coalesce((select jsonb_agg(jsonb_build_object('x',sp.value->'x','y',sp.value->'y','monster_id',mo.id) order by sp.ord)
          from m, jsonb_array_elements(m.spawns) with ordinality sp(value,ord)
          join public.catalog_monsters mo on mo.source_id=sp.value->>'m' and mo.deleted_at is null),'[]'),
  -- NPC 표에 있는 NPC만. 퀘스트 수는 지우지 않은 퀘스트 중 이 NPC가 시작하는 것.
  'npcs', coalesce((select jsonb_agg(jsonb_build_object('id',n.source_id,'name',n.name,'v',n.image_v,'x',e.value->'x','y',e.value->'y',
          'quests',(select count(*) from public.catalog_quests q where q.deleted_at is null and q.start_npc->>'id'=n.source_id::text)) order by e.ord)
          from m, jsonb_array_elements(m.npcs) with ordinality e(value,ord)
          join public.catalog_npcs n on n.source_id::text=e.value->>'id'),'[]'),
  'revision', (select revision from public.catalog_revision where singleton)) end
$$;

-- NPC 목록: 이름·번호·나오는 맵 이름/지역으로 찾는다. 맵에 서 있는 NPC부터, 그다음 이름 순.
create or replace function public.catalog_search_npcs(p_query text default '', p_page integer default 0)
returns jsonb language sql stable security invoker set search_path='' as $$
 with q as (
  select btrim(coalesce(p_query,'')) raw, lower(regexp_replace(coalesce(p_query,''),'\s+','','g')) norm
 ), placed as (
  select (e.value->>'id')::integer nid, m.source_id map_id, m.name map_name, m.street_name
  from public.catalog_maps m, jsonb_array_elements(m.npcs) e where coalesce(e.value->>'id','') ~ '^[0-9]{1,9}$'
 ), quests as (
  select (x.n->>'id')::integer nid, count(distinct q.source_id) n
  from public.catalog_quests q cross join lateral (values (q.start_npc), (q.end_npc)) x(n)
  where q.deleted_at is null and coalesce(x.n->>'id','') ~ '^[0-9]{1,9}$' group by 1
 ), shown as (
  select n.source_id, n.name, n.image_v, n.name_source,
   (select count(distinct p.map_id) from placed p where p.nid=n.source_id) map_count,
   coalesce((select qq.n from quests qq where qq.nid=n.source_id),0) quest_count,
   (select jsonb_build_object('source_id',p.map_id,'name',p.map_name,'street_name',p.street_name) from placed p where p.nid=n.source_id order by p.map_id limit 1) first_map
  from public.catalog_npcs n
 ), matched as (
  select s.* from shown s, q
  where q.norm='' or strpos(lower(regexp_replace(s.name,'\s+','','g')), q.norm)>0 or s.source_id::text=q.raw
   or exists(select 1 from placed p where p.nid=s.source_id and (strpos(lower(regexp_replace(p.map_name,'\s+','','g')), q.norm)>0
             or strpos(lower(regexp_replace(coalesce(p.street_name,''),'\s+','','g')), q.norm)>0))
 ), page as (
  select m.*, row_number() over (order by (m.map_count=0), (lower(regexp_replace(m.name,'\s+','','g'))=(select norm from q)) desc, m.name, m.source_id) rn
  from matched m order by rn limit 24 offset greatest(0, least(coalesce(p_page,0),10000))*24
 ) select jsonb_build_object(
  'rows', coalesce((select jsonb_agg(jsonb_build_object('source_id',p.source_id,'name',p.name,'v',p.image_v,'name_source',p.name_source,
     'map_count',p.map_count,'quest_count',p.quest_count,'first_map',p.first_map) order by p.rn) from page p),'[]'),
  'total', (select count(*) from matched),
  'revision', (select revision from public.catalog_revision where singleton))
$$;

-- NPC 상세: NPC + 서 있는 맵(자리 포함) + 시작·완료하는 퀘스트(레벨 순).
create or replace function public.catalog_npc_detail(p_source_id integer)
returns jsonb language sql stable security invoker set search_path='' as $$
 with n as (select * from public.catalog_npcs where source_id=p_source_id)
 select case when not exists(select 1 from n) then null else jsonb_build_object(
  'npc', (select jsonb_build_object('id',id,'source_id',source_id,'name',name,'v',image_v,'name_source',name_source,'version',md5(extract(epoch from updated_at)::text)) from n),
  'maps', coalesce((select jsonb_agg(jsonb_build_object('source_id',m.source_id,'name',m.name,'street_name',m.street_name,'image_v',coalesce(m.minimap->>'v',m.render->>'v'),'minimap',m.minimap,'x',e.value->'x','y',e.value->'y') order by m.street_name nulls last, m.name, m.source_id)
          from public.catalog_maps m, jsonb_array_elements(m.npcs) e where e.value->>'id'=p_source_id::text),'[]'),
  'start_quests', coalesce((select jsonb_agg(jsonb_build_object('source_id',q.source_id,'name',q.name,'min_level',q.min_level,'region',q.region) order by q.min_level nulls first, q.name)
          from public.catalog_quests q where q.deleted_at is null and q.start_npc->>'id'=p_source_id::text),'[]'),
  'end_quests', coalesce((select jsonb_agg(jsonb_build_object('source_id',q.source_id,'name',q.name,'min_level',q.min_level,'region',q.region) order by q.min_level nulls first, q.name)
          from public.catalog_quests q where q.deleted_at is null and q.end_npc->>'id'=p_source_id::text),'[]'),
  'revision', (select revision from public.catalog_revision where singleton)) end
$$;

revoke all on function public.catalog_search_npcs(text,integer), public.catalog_npc_detail(integer) from public;
grant execute on function public.catalog_search_npcs(text,integer), public.catalog_npc_detail(integer), public.catalog_map_detail(uuid,integer) to anon, authenticated, service_role;

select catalog_import_private.sync_quest_npcs();
update public.catalog_revision set revision=revision+1, updated_at=now() where singleton;
insert into catalog_import_private.completed_migrations(name) values('102_catalog_npcs') on conflict do nothing;
commit;
