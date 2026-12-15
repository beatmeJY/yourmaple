-- 118: 뉴리프시티 지하철 개찰구 NPC(9201068) 이름을 한국어로(2026-12-15 사용자 요청).
-- 102(catalog_npcs) 이후 실행. 수집 이름(NLC ticket gate) 그대로인 행만 바꾸고 운영자 이름으로 표시해,
-- NPC 자료를 다시 등록해도 이 이름을 덮지 않는다. 다시 실행해도 안전하다.
begin;
update public.catalog_npcs
   set name = 'NLC 개찰구', name_source = 'operator', updated_at = now()
 where source_id = 9201068 and name = 'NLC ticket gate';
commit;

select source_id, name, name_source from public.catalog_npcs where source_id = 9201068;
