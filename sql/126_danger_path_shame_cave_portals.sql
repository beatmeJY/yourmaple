-- 126: 위험의 길(610020004)·수치의 동굴(610020012) 포탈을 원본대로(2026-12-18 사용자 제보: 두 맵 포탈 정보가 없음·이상함).
-- 원본 GMS/62·83·92 위험의 길: CM5_1(-185,-158) → 산비탈 초입 CM3_5, CM5_2(-379,-1479) → 수치의 동굴 CC_3w,
--   CM5_3(-633,-2559) → 산비탈 후반부 CM6_2. 원본 GMS/92 수치의 동굴: CC_3w(242,-95) → 위험의 길 CM5_2.
-- 운영 자료는 위험의 길에 CM5_2 가 없고, 산비탈 후반부행 portal1 은 자리(-846,-2175)가 틀리고 도착점이 비어 있었다.
--   떨어지면 아래로 보내는 함정 포탈 CM3_c… 26개는 높이가 맵 그림 밖(y 498)이라 다른 맵 값이 섞인 것으로 보이며,
--   사용자 결정(2026-12-18)으로 우선 뺀다(원본 32개, y -51). 수치의 동굴에는 포탈이 하나도 없었다.
-- 산비탈 후반부 CM6_2 가 위험의 길 portal1 로 도착하므로 이름 portal1 은 그대로 둔다(원본 CM5_3).
-- 076 이후 실행. 예상과 다른 상태면 전체 롤백, 다시 실행해도 안전.
begin;
do $danger$
declare
  m record;
  names text[];
  danger jsonb := '[
    {"n":"CM5_1","t":1,"v":true,"h":false,"x":-185,"y":-158,"to":610020002,"tp":"portal1"},
    {"n":"CM5_2","t":1,"v":true,"h":false,"x":-379,"y":-1479,"to":610020012,"tp":"CC_3w"},
    {"n":"portal1","t":1,"v":true,"h":false,"x":-633,"y":-2559,"to":610020005,"tp":"CM6_2"}
  ]';
  cave jsonb := '[
    {"n":"CC_3w","t":1,"v":true,"h":false,"x":242,"y":-95,"to":610020004,"tp":"CM5_2"}
  ]';
  changed boolean := false;
begin
  -- 도착점 포탈이 우리 자료에 있는지
  if not exists(select 1 from public.catalog_maps, jsonb_array_elements(portals) p where source_id=610020002 and p.value->>'n'='portal1' and (p.value->>'to')::int=610020004)
     or not exists(select 1 from public.catalog_maps, jsonb_array_elements(portals) p where source_id=610020005 and p.value->>'n'='CM6_2' and (p.value->>'to')::int=610020004 and p.value->>'tp'='portal1') then
    raise exception '산비탈 초입·후반부 포탈이 예상과 다릅니다';
  end if;

  -- 위험의 길: CM5_1·portal1 과 함정 포탈(CM3_c…)만 있어야 한다(또는 이미 고친 상태)
  select id, name, portals into m from public.catalog_maps where source_id=610020004 for update;
  if not found then raise exception '위험의 길이 없습니다'; end if;
  if m.portals is distinct from danger then
    select coalesce(array_agg(p->>'n'), '{}') into names from jsonb_array_elements(coalesce(m.portals,'[]')) p where p->>'n' not like 'CM3\_c%';
    if (select array_agg(x order by x) from unnest(names) x) is distinct from array['CM5_1','portal1'] then
      raise exception '위험의 길 포탈이 예상과 다릅니다: %', names;
    end if;
    if exists(select 1 from jsonb_array_elements(m.portals) p where p->>'n'='CM5_1' and ((p->>'x')::int <> -185 or (p->>'to')::int <> 610020002)) then
      raise exception '위험의 길 CM5_1 이 예상과 다릅니다';
    end if;
    update public.catalog_maps set portals=danger where id=m.id;
    insert into public.catalog_changes(entity_type,entity_id,entity_name,operation,changes,release_label)
    values('map',m.id,m.name,'UPDATE',jsonb_build_object('portals',jsonb_build_object('old',m.portals,'new',danger)),'위험의 길·수치의 동굴 원본 포탈');
    changed := true;
  end if;

  -- 수치의 동굴: 비어 있어야 한다(또는 이미 고친 상태)
  select id, name, portals into m from public.catalog_maps where source_id=610020012 for update;
  if not found then raise exception '수치의 동굴이 없습니다'; end if;
  if m.portals is distinct from cave then
    if jsonb_array_length(coalesce(m.portals,'[]')) <> 0 then raise exception '수치의 동굴 포탈이 예상과 다릅니다'; end if;
    update public.catalog_maps set portals=cave where id=m.id;
    insert into public.catalog_changes(entity_type,entity_id,entity_name,operation,changes,release_label)
    values('map',m.id,m.name,'UPDATE',jsonb_build_object('portals',jsonb_build_object('old',m.portals,'new',cave)),'위험의 길·수치의 동굴 원본 포탈');
    changed := true;
  end if;

  if changed then update public.catalog_revision set revision=revision+1,updated_at=now() where singleton; end if;
end $danger$;
commit;
