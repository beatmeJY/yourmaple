-- 120: 갈림길3 원본 포탈 복구와 도착 위치 정정(2026-12-18).
-- GMS/92 원본 pn, tm, tn, x, y 검증. 목적지가 같더라도 서로 다른 입구를 보존한다.
-- sB3_1은 공개 HeavenMS의 Masteria_B3_1 스크립트에서 3992040 소지 조건으로 잊힌 길 sU6_1에 이동한다.
-- 메이플랜드의 실제 조건·동작은 미검증이므로 조건 포탈(c=true)로만 길찾기에 포함한다.
-- https://raw.githubusercontent.com/ronancpl/HeavenMS/master/scripts/portal/Masteria_B3_1.js
-- 106 이후 실행. 기존 포탈과 충돌하면 전체 롤백하며, 재실행 안전.
begin;
do $crossroads$
declare
  addition jsonb;
  correction jsonb;
  existing jsonb;
  m record;
  old_portals jsonb;
  new_portals jsonb;
  idx integer;
  changed boolean := false;
  additions jsonb := '[
    {"map":610010202,"portals":[
      {"n":"B3_4","t":1,"v":true,"h":true,"x":-982,"y":144,"to":610010003,"tp":"portal6"},
      {"n":"B3_1","t":1,"v":true,"h":true,"x":-561,"y":-399,"to":610010005,"tp":"portal5"},
      {"n":"B3_2","t":1,"v":true,"h":true,"x":-213,"y":-403,"to":610010104,"tp":"A5_3"},
      {"n":"B3_3","t":1,"v":true,"h":true,"x":125,"y":-459,"to":610010102,"tp":"portal1"},
      {"n":"B3_5","t":1,"v":true,"h":true,"x":237,"y":141,"to":610010103,"tp":"A4_2"},
      {"n":"B3_6","t":1,"v":true,"h":true,"x":910,"y":143,"to":610010103,"tp":"A4_8"},
      {"n":"B3_7","t":1,"v":true,"h":true,"x":-348,"y":140,"to":610010101,"tp":"portal2"},
      {"n":"sB3_1","t":8,"v":true,"h":false,"c":true,"x":592,"y":-454,"to":610010005,"tp":"portal6"}
    ]},
    {"map":610010104,"portals":[
      {"n":"A5_3","t":1,"v":true,"h":true,"x":-819,"y":198,"to":610010202,"tp":"B3_2"}
    ]}
  ]';
  corrections jsonb := '[
    {"map":610010003,"n":"portal6","to":610010202,"tp":"B3_4"},
    {"map":610010005,"n":"portal5","to":610010202,"tp":"B3_1"},
    {"map":610010103,"n":"A4_2","to":610010202,"tp":"B3_5"},
    {"map":610010000,"n":"portal3","to":610010200,"tp":"B1_5_o"},
    {"map":610010000,"n":"portal4","to":610010201,"tp":"portal6"},
    {"map":610010102,"n":"A3_2","to":610010200,"tp":"B1_4"}
  ]';
begin
  for m in
    select id, source_id, name, render, portals
    from public.catalog_maps
    where source_id in (610010000,610010003,610010005,610010102,610010103,610010104,610010202)
    order by source_id for update
  loop
    if m.render->>'v' is distinct from 'gms/92' then
      raise exception '원본 맵 버전이 바뀌었습니다: %', m.source_id;
    end if;
    old_portals := m.portals;
    new_portals := old_portals;
    for addition in
      select p.value from jsonb_array_elements(additions) a
      cross join lateral jsonb_array_elements(a.value->'portals') p
      where (a.value->>'map')::integer=m.source_id
    loop
      if not exists(select 1 from public.catalog_maps where source_id=(addition->>'to')::integer) then
        raise exception '목적지 맵 없음: %', addition->>'to';
      end if;
      select value into existing from jsonb_array_elements(new_portals) where value->>'n'=addition->>'n';
      if not found then
        new_portals := new_portals || jsonb_build_array(addition);
      elsif not (existing @> addition) then
        raise exception '기존 포탈과 충돌: % / %', m.source_id, addition->>'n';
      end if;
    end loop;
    for correction in
      select value from jsonb_array_elements(corrections) where (value->>'map')::integer=m.source_id
    loop
      select value, (ord-1)::integer into existing, idx
      from jsonb_array_elements(new_portals) with ordinality e(value,ord)
      where value->>'n'=correction->>'n';
      if not found or existing->>'to' is distinct from correction->>'to' then
        raise exception '도착점 정정 대상 불일치: % / %', m.source_id, correction->>'n';
      end if;
      if coalesce(existing->>'tp','') not in ('',correction->>'tp') then
        raise exception '기존 도착점과 충돌: % / %', m.source_id, correction->>'n';
      end if;
      new_portals := jsonb_set(new_portals,array[idx::text,'tp'],correction->'tp');
    end loop;
    if new_portals is distinct from old_portals then
      update public.catalog_maps set portals=new_portals where id=m.id;
      insert into public.catalog_changes(entity_type,entity_id,entity_name,operation,changes,release_label)
      values('map',m.id,m.name,'UPDATE',jsonb_build_object('portals',jsonb_build_object('old',old_portals,'new',new_portals)),'갈림길 포탈 복구 및 도착점 교정');
      changed := true;
    end if;
  end loop;
  if (select count(*) from public.catalog_maps where source_id in (610010000,610010003,610010005,610010102,610010103,610010104,610010202)) <> 7 then
    raise exception '갈림길 포탈 교정 대상 맵이 없습니다.';
  end if;
  if changed then
    update public.catalog_revision set revision=revision+1,updated_at=now() where singleton;
  end if;
end $crossroads$;
commit;
