-- 맵 줄임말 검색(2026-12-18 사용자 요청: "망2" → 망각의 길2). 097 이후 전체 실행. 재실행 가능.
-- 화면 js/map-quick-search.js 와 같은 규칙. 띄어쓰기·대소문자 무시.
-- 맞는 맵: 이름·지역·맵 번호·나오는 몬스터 이름에 그대로 들어 있음(097 그대로) + 적은 글자가 이름에 순서대로 들어 있음(새로).
-- 순위: 맵 번호·이름이 똑같음 → 이름이 그 글자로 시작 → 이름에 들어 있음 → 첫 글자부터 순서대로 → 순서대로 → 지역·몬스터만 맞음.
-- 같은 순위에서는 적은 숫자가 이름의 숫자와 통째로 같은 맵 먼저(망2 → 망각의 길2 가 망각의 길12 보다 먼저), 줄임말로 맞은 맵은 짧은 이름 먼저,
-- 그다음은 097 정렬(레벨·지역·이름).
-- 읽기 권한·인자·돌려주는 모양·지역 집계는 097 그대로.
begin;
create or replace function public.catalog_search_maps(p_query text default '', p_street text default '', p_page integer default 0)
returns jsonb language sql stable security invoker set search_path='' as $$
 with q as (
  select norm, street,
   -- 글자 사이에 % 를 넣은 LIKE 꼴(%·_·\ 는 글자 그대로 찾게 막는다). 첫 글자부터 맞는지 보는 꼴은 앞 % 를 뺀다.
   (select string_agg(replace(replace(replace(c,'\','\\'),'%','\%'),'_','\_'), '%' order by i) from regexp_split_to_table(norm,'') with ordinality t(c,i)) chars
  from (select lower(regexp_replace(coalesce(p_query,''),'\s+','','g')) norm, nullif(btrim(coalesce(p_street,'')),'') street) x
 ), shown as (
  select m.id, m.source_id, m.name, m.street_name, m.name_source, coalesce(m.minimap->>'v', m.render->>'v') image_v,
   lower(regexp_replace(m.name,'\s+','','g')) name_norm,
   count(mo.id) monster_count, min(mo.level) min_level, max(mo.level) max_level,
   (array_agg(jsonb_build_object('id',mo.id,'name',mo.name,'level',mo.level,'source_id',mo.source_id,'image_url',mo.image_url,'image_fallback_url',(select l.image_url from public.catalog_monsters l where l.id=mo.image_link_monster_id)) order by mo.level, mo.name) filter (where mo.id is not null))[1:4] monsters
  from public.catalog_maps m
  left join public.catalog_map_monsters c on c.map_id=m.id
  left join public.catalog_monsters mo on mo.id=c.monster_id and mo.deleted_at is null
  group by m.id
 ), ranked as (
  select s.*,
   case
    when q.norm='' then 0
    when s.name_norm=q.norm or s.source_id::text=q.norm or lower(regexp_replace(regexp_replace(s.name,'^.*[:：]',''),'\s+','','g'))=q.norm then 0
    when left(s.name_norm, length(q.norm))=q.norm then 1
    when strpos(s.name_norm, q.norm)>0 then 2
    when s.name_norm like q.chars || '%' then 3
    when s.name_norm like '%' || q.chars || '%' then 4
    when strpos(lower(regexp_replace(coalesce(s.street_name,''),'\s+','','g')), q.norm)>0
      or exists(select 1 from public.catalog_map_monsters c join public.catalog_monsters mo on mo.id=c.monster_id and mo.deleted_at is null
                where c.map_id=s.id and strpos(lower(regexp_replace(mo.name,'\s+','','g')), q.norm)>0) then 5
   end match_rank,
   case when exists(select 1 from regexp_matches(q.norm,'[0-9]+','g') n(v)
                    where s.name_norm !~ ('(^|[^0-9])' || n.v[1] || '([^0-9]|$)')) then 1 else 0 end number_miss
  from shown s, q
 ), matched as (
  select * from ranked where match_rank is not null
 ), filtered as (
  select m.* from matched m, q where q.street is null or m.street_name=q.street
 ), page as (
  select f.*, row_number() over (order by f.match_rank, f.number_miss, case when f.match_rank in (3,4) then length(f.name_norm) end, f.min_level nulls last, f.street_name nulls last, f.name, f.source_id) rn
  from filtered f order by rn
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
