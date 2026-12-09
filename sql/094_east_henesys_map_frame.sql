-- 076 이후 전체 실행. 다른 맵·연결·포탈/몬스터 좌표는 보존합니다. 재실행 가능.
-- 같은 gms/92 프레임 900의 타일 322개·오브젝트 58개 경계 = 실제 PNG 2330×979.
do $map094$
declare
 m public.catalog_maps;
 old_render jsonb := '{"v":"gms/92","ox":-741,"oy":-370,"w":2331,"h":906}';
 new_render jsonb := '{"v":"gms/92","ox":-747,"oy":-413,"w":2330,"h":979}';
 old_mini jsonb := '{"v":"gms/92","cx":800,"cy":490,"w":2427,"h":1104}';
 new_mini jsonb := '{"v":"gms/92","cx":801,"cy":563,"w":2428,"h":1177}';
 diff jsonb;
begin
 perform pg_advisory_xact_lock(20261028,43);
 select * into m from public.catalog_maps where source_id=100020000 for update;
 if not found then raise exception '헤네시스동쪽풀숲 맵이 없습니다. 076과 맵 자료 등록을 확인하세요.'; end if;
 if m.render not in (old_render,new_render) or m.render is null
    or m.minimap not in (old_mini,new_mini) or m.minimap is null then
  raise exception '헤네시스동쪽풀숲 좌표 자료가 예상과 다릅니다. 운영 수정값을 검토하세요.';
 end if;
 if m.render=new_render and m.minimap=new_mini then return; end if;
 diff:=jsonb_build_object('render',jsonb_build_object('old',m.render,'new',new_render),
                         'minimap',jsonb_build_object('old',m.minimap,'new',new_mini));
 update public.catalog_maps set render=new_render,minimap=new_mini where id=m.id;
 insert into public.catalog_changes(entity_type,entity_id,entity_name,operation,changes,release_label)
 values('map',m.id,m.name,'UPDATE',diff,'맵 이미지·좌표 기준 일치 보완');
 update public.catalog_revision set revision=revision+1,updated_at=now() where singleton;
end;
$map094$;
select source_id,name,render,minimap,jsonb_array_length(portals) as portal_count
from public.catalog_maps where source_id=100020000;
