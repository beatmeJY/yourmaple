-- 104: NPC 목록 검색(catalog_search_npcs) 속도 고침. 2026-12-09 운영에서 빈 검색이 시간 초과(statement timeout)로 실패.
-- 원인: 102 는 NPC 한 명마다 맵 자리 목록 전체를 세 번씩 다시 훑었다(맞물린 하위 질의).
-- 고침: 맵 자리·퀘스트 수를 NPC 번호별로 한 번에 모은 뒤 이어 붙인다. 돌려주는 값·순서·검색 규칙은 102 와 같다.
-- 102 이후 실행. 표·자료는 바꾸지 않으며 여러 번 실행해도 같다.
begin;

do $$ begin
  if not exists (select 1 from catalog_import_private.completed_migrations where name = '102_catalog_npcs') then
    raise exception '먼저 sql/102_catalog_npcs.sql 을 실행해 주세요.';
  end if;
end $$;

create or replace function public.catalog_search_npcs(p_query text default '', p_page integer default 0)
returns jsonb language sql stable security invoker set search_path='' as $$
 with q as (
  select btrim(coalesce(p_query,'')) raw, lower(regexp_replace(coalesce(p_query,''),'\s+','','g')) norm
 ), placed as (
  select (e.value->>'id')::integer nid, m.source_id map_id, m.name map_name, m.street_name
  from public.catalog_maps m, jsonb_array_elements(m.npcs) e
  where jsonb_array_length(m.npcs) > 0 and coalesce(e.value->>'id','') ~ '^[0-9]{1,9}$'
 ), maps_by as (
  -- NPC 번호별: 맵 수, 번호가 가장 작은 맵, 찾기용 맵·지역 이름(띄어쓰기 없앤 소문자)
  select nid, count(distinct map_id) map_count,
   (array_agg(jsonb_build_object('source_id',map_id,'name',map_name,'street_name',street_name) order by map_id))[1] first_map,
   string_agg(lower(regexp_replace(map_name||'|'||coalesce(street_name,''),'\s+','','g')), '|') places
  from placed group by nid
 ), quests as (
  select (x.n->>'id')::integer nid, count(distinct t.source_id) n
  from public.catalog_quests t cross join lateral (values (t.start_npc), (t.end_npc)) x(n)
  where t.deleted_at is null and coalesce(x.n->>'id','') ~ '^[0-9]{1,9}$' group by 1
 ), matched as (
  select n.source_id, n.name, n.image_v, n.name_source, coalesce(mb.map_count,0) map_count, coalesce(qq.n,0) quest_count, mb.first_map,
   lower(regexp_replace(n.name,'\s+','','g')) key
  from public.catalog_npcs n cross join q
  left join maps_by mb on mb.nid = n.source_id
  left join quests qq on qq.nid = n.source_id
  where q.norm='' or strpos(lower(regexp_replace(n.name,'\s+','','g')), q.norm)>0 or n.source_id::text=q.raw
   or strpos(coalesce(mb.places,''), q.norm)>0
 ), page as (
  select m.*, row_number() over (order by (m.map_count=0), (m.key=(select norm from q)) desc, m.name, m.source_id) rn
  from matched m order by rn limit 24 offset greatest(0, least(coalesce(p_page,0),10000))*24
 ) select jsonb_build_object(
  'rows', coalesce((select jsonb_agg(jsonb_build_object('source_id',p.source_id,'name',p.name,'v',p.image_v,'name_source',p.name_source,
     'map_count',p.map_count,'quest_count',p.quest_count,'first_map',p.first_map) order by p.rn) from page p),'[]'),
  'total', (select count(*) from matched),
  'revision', (select revision from public.catalog_revision where singleton))
$$;
revoke all on function public.catalog_search_npcs(text,integer) from public;
grant execute on function public.catalog_search_npcs(text,integer) to anon, authenticated;

insert into catalog_import_private.completed_migrations(name) values ('104_catalog_npc_search_fast') on conflict do nothing;
commit;
