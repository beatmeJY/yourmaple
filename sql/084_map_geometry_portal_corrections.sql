-- 076 이후 실행. 검증한 맵 원점·포탈 연결만 교정합니다. 전체 실행/재실행 가능.
-- 임시 테이블 없이 하나의 원자적 블록으로 실행합니다.
do $map084$
declare
 before_rows jsonb;
 changed_count integer;
begin
 perform pg_advisory_xact_lock(20261028,43);
 perform 1 from public.catalog_maps where source_id in (220060400,220070400,220080000) for update;
 select coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb) into before_rows
 from public.catalog_maps m where source_id in (220060400,220070400,220080000);

-- 실제 렌더링 프레임(900)의 오브젝트 좌표·그림 원점으로 계산한 경계.
-- 알려진 기존 값에만 적용하여 다른 버전/별도 교정값을 덮지 않습니다.
with fixes(source_id,old_x,old_y,new_x,new_y,w,h) as (values
 (220060400,-2241,-416,-2225,-302,3003,409),
 (220070400,-2206,-550,-2225,-556,3003,663),
 (220080000,-2341,-634,-2344,-631,4151,422)
)
update public.catalog_maps m set render=m.render||jsonb_build_object('ox',f.new_x,'oy',f.new_y)
from fixes f where m.source_id=f.source_id and m.render->>'v'='gms/92'
 and (m.render->>'ox')::numeric=f.old_x and (m.render->>'oy')::numeric=f.old_y
 and (m.render->>'w')::numeric=f.w and (m.render->>'h')::numeric=f.h;

-- 시계탑 깊은 곳 왼쪽 포탈: 시간의 길4가 아니라 뒤틀린 회랑으로 연결.
update public.catalog_maps m set portals=(
 select jsonb_agg(case when p->>'n'='st00' and p->>'to'='220060300'
 then p||jsonb_build_object('to',220060400,'x',-2107,'y',-335,'tp','portal2') else p end order by ord)
 from jsonb_array_elements(m.portals) with ordinality as e(p,ord)
) where m.source_id=220080000 and exists(select 1 from jsonb_array_elements(m.portals) p where p->>'n'='st00' and p->>'to'='220060300');
-- 돌아오는 포탈 이름도 올바른 반대편 포탈에 연결합니다.
update public.catalog_maps m set portals=(
 select jsonb_agg(case when p->>'n'='portal2' and p->>'to'='220080000'
 then p||jsonb_build_object('tp','st00') else p end order by ord)
 from jsonb_array_elements(m.portals) with ordinality as e(p,ord)
) where m.source_id=220060400 and exists(select 1 from jsonb_array_elements(m.portals) p
 where p->>'n'='portal2' and p->>'to'='220080000' and coalesce(p->>'tp','')<>'st00');

insert into public.catalog_changes(entity_type,entity_id,entity_name,operation,changes,release_label)
select 'map',m.id,m.name,'UPDATE',
 (case when b->'render' is distinct from m.render then jsonb_build_object('render',jsonb_build_object('old',b->'render','new',m.render)) else '{}'::jsonb end)||
 (case when b->'portals' is distinct from m.portals then jsonb_build_object('portals',jsonb_build_object('old',b->'portals','new',m.portals)) else '{}'::jsonb end),
 '맵 기준점·포탈 연결 교정'
from public.catalog_maps m join jsonb_array_elements(before_rows) b on m.id=(b->>'id')::uuid
where (b->'render',b->'portals') is distinct from (m.render,m.portals);
get diagnostics changed_count = row_count;
if changed_count > 0 then
 update public.catalog_revision set revision=revision+1,updated_at=now() where singleton;
end if;
end;
$map084$;

-- 적용 결과 확인(교정된 원점과 포탈 목적지).
select source_id,render,portals from public.catalog_maps
where source_id in (220060400,220070400,220080000) order by source_id;
