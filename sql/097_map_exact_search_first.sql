-- 087 이후 전체 실행. 정확한 이름/지역 접두사를 뺀 이름/맵 번호를 페이지 분할 전에 우선 정렬합니다.
-- 재실행 가능. 읽기 권한·조회 조건·지역 집계·나머지 정렬은 유지합니다.
begin;
create or replace function public.catalog_search_maps(p_query text default '', p_street text default '', p_page integer default 0)
returns jsonb language sql stable security invoker set search_path='' as $$
 with q as (
  select btrim(coalesce(p_query,'')) raw, lower(regexp_replace(coalesce(p_query,''),'\s+','','g')) norm, nullif(btrim(coalesce(p_street,'')),'') street
 ), shown as (
  select m.id, m.source_id, m.name, m.street_name, m.name_source, coalesce(m.minimap->>'v', m.render->>'v') image_v,
   count(mo.id) monster_count, min(mo.level) min_level, max(mo.level) max_level,
   (array_agg(jsonb_build_object('id',mo.id,'name',mo.name,'level',mo.level,'source_id',mo.source_id,'image_url',mo.image_url,'image_fallback_url',(select l.image_url from public.catalog_monsters l where l.id=mo.image_link_monster_id)) order by mo.level, mo.name) filter (where mo.id is not null))[1:4] monsters
  from public.catalog_maps m
  left join public.catalog_map_monsters c on c.map_id=m.id
  left join public.catalog_monsters mo on mo.id=c.monster_id and mo.deleted_at is null
  group by m.id
 ), matched as (
  select s.* from shown s, q
  where q.norm='' or strpos(lower(regexp_replace(s.name,'\s+','','g')), q.norm)>0
   or strpos(lower(regexp_replace(coalesce(s.street_name,''),'\s+','','g')), q.norm)>0 or s.source_id::text=q.norm
   or exists(select 1 from public.catalog_map_monsters c join public.catalog_monsters mo on mo.id=c.monster_id and mo.deleted_at is null
             where c.map_id=s.id and strpos(lower(regexp_replace(mo.name,'\s+','','g')), q.norm)>0)
 ), filtered as (
  select m.* from matched m, q where q.street is null or m.street_name=q.street
 ), page as (
  select f.*, row_number() over (order by case when q.norm<>'' and (lower(regexp_replace(f.name,'\s+','','g'))=q.norm or lower(regexp_replace(regexp_replace(f.name,'^.*[:：]',''),'\s+','','g'))=q.norm or f.source_id::text=q.norm) then 0 else 1 end, f.min_level nulls last, f.street_name nulls last, f.name, f.source_id) rn
  from filtered f cross join q order by rn
  limit 24 offset greatest(0, least(coalesce(p_page,0),10000))*24
 ) select jsonb_build_object(
  'rows', coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'source_id',p.source_id,'name',p.name,'street_name',p.street_name,'name_source',p.name_source,'image_v',p.image_v,
     'monster_count',p.monster_count,'min_level',p.min_level,'max_level',p.max_level,'monsters',coalesce(to_jsonb(p.monsters),'[]'::jsonb)) order by p.rn) from page p),'[]'),
  'total', (select count(*) from filtered),
  'streets', coalesce((select jsonb_object_agg(coalesce(street_name,''), n) from (select street_name, count(*) n from matched group by street_name) s),'{}'),
  'revision', (select revision from public.catalog_revision where singleton))
$$;


update public.catalog_revision set revision=revision+1,updated_at=now() where singleton;
commit;
