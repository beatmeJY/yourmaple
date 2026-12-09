-- 107: 아리안트마을 → 허름한 빈집(260000201) 히든 포탈 추가(2026-12-09 사용자 제보: 허름한 빈집 히든 스트리트가 안 보임).
-- 원인: 원본 게임 자료에서 이 포탈(hiden00, 1734,284)은 스크립트 포탈(종류 8)이라 목적지 칸이 비어 있어
--   수집 자료와 원본 대조 도구(106) 모두 빠뜨렸다. 허름한 빈집 → 아리안트마을 out00 은 이미 있다.
-- 076 이후 실행. 이미 260000201 로 가는 포탈이 있으면 아무것도 안 한다(재실행 안전).
begin;
do $map107$
declare m record; p jsonb := '{"n":"hiden00","t":8,"v":true,"h":true,"c":true,"x":1734,"y":284,"to":260000201,"tp":"out00"}';
begin
 select * into m from public.catalog_maps where source_id=260000200 for update;
 if not found then raise exception '아리안트마을(260000200)이 없습니다.'; end if;
 if not exists (select 1 from public.catalog_maps where source_id=260000201) then raise exception '허름한 빈집(260000201)이 없습니다.'; end if;
 if exists (select 1 from jsonb_array_elements(m.portals) e where (e.value->>'to')::bigint=260000201) then
  raise notice '이미 허름한 빈집으로 가는 포탈이 있습니다.'; return;
 end if;
 update public.catalog_maps set portals=portals||jsonb_build_array(p) where id=m.id;
 insert into public.catalog_changes(entity_type,entity_id,entity_name,operation,changes,release_label)
  values('map',m.id,m.name,'UPDATE',jsonb_build_object('portals',jsonb_build_object('old',m.portals,'new',m.portals||jsonb_build_array(p))),'허름한 빈집 히든 포탈 추가');
 update public.catalog_revision set revision=revision+1, updated_at=now() where singleton;
end $map107$;
commit;
