-- 128: 무릉(250000000)에 NPC 진진(2091008) 추가(2026-12-18 메이플랜드 패치 "무릉: NPC 진진 추가", 사용자 요청 [진술]).
-- 공지는 맵·자리·번호를 알려 주지 않았다. 원본 GMS 83·92·KMS 284 모두 무릉 (-2677,-741)(GMS 92 발판 304 위, KMS 284 는 -2678,-740)에
--   진진(KMS 이름 "진진", GMS "Jin Jin")이 있고, 우리 무릉 맵은 GMS 92 그림 기준이라 GMS 92 자리를 쓴다.
-- NPC 표에 없으면 넣고(그림 gms/92), 무릉 NPC 자리에 없으면 더한다. 102 이후 실행, 다시 실행해도 안전.
begin;
do $jinjin$
declare
  m record;
  new_npcs jsonb;
begin
  insert into public.catalog_npcs(source_id,name,image_v) values(2091008,'진진','gms/92')
  on conflict (source_id) do nothing;
  select id, name, npcs, render into m from public.catalog_maps where source_id=250000000 for update;
  if not found then raise exception '무릉 맵이 없습니다'; end if;
  if m.render->>'v' is distinct from 'gms/92' then raise exception '무릉 맵 그림 버전이 예상과 다릅니다: %', m.render->>'v'; end if;
  if exists(select 1 from jsonb_array_elements(m.npcs) e where (e.value->>'id')::int=2091008) then return; end if; -- 이미 있음
  new_npcs := m.npcs || '[{"x":-2677,"y":-741,"id":2091008}]'::jsonb;
  update public.catalog_maps set npcs=new_npcs where id=m.id;
  insert into public.catalog_changes(entity_type,entity_id,entity_name,operation,changes,release_label)
  values('map',m.id,m.name,'UPDATE',jsonb_build_object('npcs',jsonb_build_object('before',m.npcs,'after',new_npcs)),'메이플랜드 2026-12-18 패치 · 진진');
  update public.catalog_revision set revision=revision+1,updated_at=now() where singleton;
end $jinjin$;
commit;
