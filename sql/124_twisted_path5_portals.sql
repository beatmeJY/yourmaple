-- 124: 뒤틀린 길5(610010104) 포탈을 원본대로 5개로(2026-12-18 사용자 제보: 뒤틀린 길5 포탈이 이상함).
-- 원본 GMS/92(검증된 포탈 목록) 뒤틀린 길5: A5_2 → 뒤틀린 길3 A3_3, A5_3 → 갈림길3 B3_2, A5_4 → 뒤틀린 길4 A4_4,
--   A5_8 → 뒤틀린 길4 A4_9, A5_9 → 뒤틀린 길2 A2_4. 수집 자료에는 이 맵 포탈이 하나도 없었고,
--   106·120 이 A5_4(도착점이 틀린 portal1)·A5_3 만 숨은 포탈로 넣었다. 나머지 셋은 돌아오는 포탈이 없는 한 방향 길이라 106 이 뺐었다.
-- 도착점 이름은 우리 자료의 이름을 쓴다(원본 A3_3 = 뒤틀린 길3 portal3, 원본 A4_9 = 뒤틀린 길4 portal1).
-- 모양은 같은 뒤틀린 길1~4 처럼 보이는 포탈로 한다(메이플랜드 화면은 미확인).
-- 뒤틀린 길4 portal1(원본 A4_9 → A5_8)의 비어 있던 도착점도 A5_8 로 채운다.
-- 076·106·120 이후 실행. 예상과 다른 상태면 전체 롤백, 재실행 안전(바뀔 것이 없으면 그대로).
begin;
do $twisted5$
declare
  m record;
  want jsonb := '[
    {"n":"A5_2","t":1,"v":true,"h":false,"x":-1607,"y":198,"to":610010102,"tp":"portal3"},
    {"n":"A5_3","t":1,"v":true,"h":false,"x":-819,"y":198,"to":610010202,"tp":"B3_2"},
    {"n":"A5_4","t":1,"v":true,"h":false,"x":50,"y":204,"to":610010103,"tp":"A4_4"},
    {"n":"A5_8","t":1,"v":true,"h":false,"x":892,"y":200,"to":610010103,"tp":"portal1"},
    {"n":"A5_9","t":1,"v":true,"h":false,"x":1650,"y":202,"to":610010101,"tp":"A2_4"}
  ]';
  names text[];
  idx integer;
  existing jsonb;
  new_portals jsonb;
  changed boolean := false;
begin
  -- 도착점으로 쓰는 포탈이 우리 자료에 그대로 있는지 먼저 본다.
  if (select count(*) from public.catalog_maps where source_id in (610010101,610010102,610010103,610010104,610010202)) <> 5 then
    raise exception '뒤틀린 길 맵이 없습니다';
  end if;
  if not exists(select 1 from public.catalog_maps, jsonb_array_elements(portals) p where source_id=610010102 and p.value->>'n'='portal3' and (p.value->>'x')::int between -700 and -640)
     or not exists(select 1 from public.catalog_maps, jsonb_array_elements(portals) p where source_id=610010103 and p.value->>'n'='portal1' and (p.value->>'to')::int=610010104)
     or not exists(select 1 from public.catalog_maps, jsonb_array_elements(portals) p where source_id=610010103 and p.value->>'n'='A4_4')
     or not exists(select 1 from public.catalog_maps, jsonb_array_elements(portals) p where source_id=610010101 and p.value->>'n'='A2_4')
     or not exists(select 1 from public.catalog_maps, jsonb_array_elements(portals) p where source_id=610010202 and p.value->>'n'='B3_2') then
    raise exception '도착점 포탈이 예상과 다릅니다';
  end if;

  -- 뒤틀린 길5: 지금은 A5_3·A5_4 만 있어야 하고(또는 이미 고친 5개), 그 밖의 포탈이 있으면 멈춘다.
  select id, name, render, portals into m from public.catalog_maps where source_id=610010104 for update;
  if m.render->>'v' is distinct from 'gms/92' then raise exception '뒤틀린 길5 그림 버전이 바뀌었습니다'; end if;
  select coalesce(array_agg(p->>'n' order by p->>'n'), '{}') into names from jsonb_array_elements(coalesce(m.portals,'[]')) p;
  if m.portals is distinct from want then
    if names is distinct from array['A5_3','A5_4'] then raise exception '뒤틀린 길5 포탈이 예상과 다릅니다: %', names; end if;
    update public.catalog_maps set portals=want where id=m.id;
    insert into public.catalog_changes(entity_type,entity_id,entity_name,operation,changes,release_label)
    values('map',m.id,m.name,'UPDATE',jsonb_build_object('portals',jsonb_build_object('old',m.portals,'new',want)),'뒤틀린 길5 원본 포탈 복구');
    changed := true;
  end if;

  -- 뒤틀린 길4 portal1 의 도착점(원본 A4_9 → A5_8)
  select id, name, portals into m from public.catalog_maps where source_id=610010103 for update;
  select value, (ord-1)::integer into existing, idx from jsonb_array_elements(m.portals) with ordinality e(value,ord) where value->>'n'='portal1';
  if coalesce(existing->>'tp','') not in ('','A5_8') then raise exception '뒤틀린 길4 portal1 도착점이 예상과 다릅니다'; end if;
  if coalesce(existing->>'tp','') = '' then
    new_portals := jsonb_set(m.portals, array[idx::text,'tp'], '"A5_8"');
    update public.catalog_maps set portals=new_portals where id=m.id;
    insert into public.catalog_changes(entity_type,entity_id,entity_name,operation,changes,release_label)
    values('map',m.id,m.name,'UPDATE',jsonb_build_object('portals',jsonb_build_object('old',m.portals,'new',new_portals)),'뒤틀린 길5 원본 포탈 복구');
    changed := true;
  end if;

  if changed then update public.catalog_revision set revision=revision+1,updated_at=now() where singleton; end if;
end $twisted5$;
commit;
