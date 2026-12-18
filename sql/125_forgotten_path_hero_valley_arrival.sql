-- 125: 잊힌 길(610010005) → 영웅의 골짜기1(610020000) 포탈의 도착 포탈을 채운다(2026-12-18 사용자 제보:
--   이 포탈로 넘어가면 어디서 왔는지 포탈 표시가 안 남음).
-- 원본 GMS/92 는 잊힌 길 U6_2 의 도착 포탈을 "CM_AA" 로 적었지만 영웅의 골짜기1에는 그런 포탈이 없고,
--   잊힌 길로 돌아가는 포탈은 CM1_AA(-1810, 83) 하나뿐이다(원본 오타로 보임). 그래서 096 이 도착점을 못 채웠다.
-- 잊힌 길 portal1(우리 자료 이름, 원본 U6_2)의 도착점이 비어 있고 영웅의 골짜기1에 잊힌 길로 가는 CM1_AA 가 있을 때만 바꾼다.
-- 076·096 이후 실행. 예상과 다르면 멈추고 아무것도 바꾸지 않는다. 다시 실행해도 안전.
begin;
do $arrival$
declare
  m record;
  existing jsonb;
  idx integer;
  new_portals jsonb;
begin
  if not exists(select 1 from public.catalog_maps, jsonb_array_elements(portals) p
                where source_id=610020000 and p.value->>'n'='CM1_AA' and (p.value->>'to')::int=610010005) then
    raise exception '영웅의 골짜기1 CM1_AA 포탈이 예상과 다릅니다';
  end if;
  select id, name, portals into m from public.catalog_maps where source_id=610010005 for update;
  if not found then raise exception '잊힌 길이 없습니다'; end if;
  select value, (ord-1)::integer into existing, idx from jsonb_array_elements(m.portals) with ordinality e(value,ord) where value->>'n'='portal1';
  if existing is null or (existing->>'to')::int is distinct from 610020000 or (existing->>'x')::int not between -1600 and -1500 then
    raise exception '잊힌 길 portal1 이 예상과 다릅니다';
  end if;
  if coalesce(existing->>'tp','') = 'CM1_AA' then return; end if; -- 이미 고침
  if coalesce(existing->>'tp','') <> '' then raise exception '잊힌 길 portal1 도착점이 이미 다른 값입니다: %', existing->>'tp'; end if;
  new_portals := jsonb_set(m.portals, array[idx::text,'tp'], '"CM1_AA"');
  update public.catalog_maps set portals=new_portals where id=m.id;
  insert into public.catalog_changes(entity_type,entity_id,entity_name,operation,changes,release_label)
  values('map',m.id,m.name,'UPDATE',jsonb_build_object('portals',jsonb_build_object('old',m.portals,'new',new_portals)),'잊힌 길 → 영웅의 골짜기1 도착 포탈');
  update public.catalog_revision set revision=revision+1,updated_at=now() where singleton;
end $arrival$;
commit;
