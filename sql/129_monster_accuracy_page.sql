-- 몬스터 필요 명중·레벨을 사용자 참고 표에 맞춘다(2026-12-26 사용자 결정).
-- - 참고 표와 회피가 다른 21마리: 필요 명중 = 표의 회피 × 3.666(도감이 저장하는 같은 레벨 기준 값).
-- - 레벨이 다른 몬스터는 표의 레벨로. 이글루 터틀만 사용자 값(레벨 45·회피 18).
-- - 같은 몬스터가 둘인 화난 프랑켄로이드(9300140·9300152)·프랑켄로이드(9300139·9300151)는 드랍이 있는 9300140·9300139 하나씩만 남기고
--   9300152·9300151 은 숨긴다(071 논리 삭제, 복구 가능, 사용자 결정 [진술]).
-- - 표 안에서 값이 둘이거나 오타로 보이는 몬스터(블루 머쉬맘·포장마차·호돌이·망둥이)는 도감 값 그대로.
-- 필요 명중·기준 레벨은 source_data.manual_edit 에 남겨 정규화 트리거(069)가 다시 돌아도 유지된다.
-- 069·071 이후 운영자가 SQL Editor 또는 DBeaver에서 전체 실행합니다. 다시 실행해도 안전하고,
-- 몬스터가 없거나 지금 값이 예상(바꾸기 전·바꾼 뒤 둘 다)과 다르면 전체를 되돌립니다.
begin;
select pg_advisory_xact_lock(20261028,43);
select set_config('yourmaple.release_label','필요 명중·레벨 참고 표 맞춤',true);

do $$
declare
 rows constant jsonb:='[
 {"id":"3230400","name":"북치는 토끼","level_before":30,"level":31,"acc_before":43.992,"acc":43.992},
 {"id":"5130101","name":"스톤골렘","level_before":55,"level":55,"acc_before":54.99,"acc":91.65},
 {"id":"8160000","name":"게이트키퍼","level_before":108,"level":108,"acc_before":135.642,"acc":139.308},
 {"id":"8820003","name":"현자 솔로몬","level_before":180,"level":180,"acc_before":824.85,"acc":183.3},
 {"id":"8820004","name":"현자 렉스","level_before":180,"level":180,"acc_before":824.85,"acc":186.966},
 {"id":"8820005","name":"휘긴","level_before":180,"level":180,"acc_before":824.85,"acc":190.632},
 {"id":"8820006","name":"무닌","level_before":180,"level":180,"acc_before":824.85,"acc":194.298},
 {"id":"8820002","name":"아리엘","level_before":180,"level":180,"acc_before":824.85,"acc":197.964},
 {"id":"9300274","name":"시니컬한 주황버섯","level_before":8,"level":8,"acc_before":0,"acc":3.666},
 {"id":"9500144","name":"코-크 달팽이","level_before":10,"level":10,"acc_before":0,"acc":7.332},
 {"id":"9500151","name":"코-크 슬라임","level_before":15,"level":15,"acc_before":3.666,"acc":36.66},
 {"id":"9500152","name":"코-크 버섯","level_before":20,"level":20,"acc_before":3.666,"acc":25.662},
 {"id":"9500153","name":"코-크텀프","level_before":25,"level":25,"acc_before":14.664,"acc":29.328},
 {"id":"9500154","name":"코-크텀프 라이트","level_before":30,"level":30,"acc_before":14.664,"acc":43.992},
 {"id":"9500143","name":"코-크 돼지","level_before":35,"level":35,"acc_before":29.328,"acc":58.656},
 {"id":"9500145","name":"코-크 씰","level_before":38,"level":38,"acc_before":29.328,"acc":65.988},
 {"id":"9500146","name":"플레이 씰","level_before":42,"level":42,"acc_before":58.656,"acc":65.988},
 {"id":"9500148","name":"이글루 터틀","level_before":45,"level":45,"acc_before":58.656,"acc":65.988},
 {"id":"4220000","name":"세르프","level_before":45,"level":47,"acc_before":73.32,"acc":73.32},
 {"id":"9500149","name":"코-크 골렘","level_before":50,"level":50,"acc_before":58.656,"acc":87.984},
 {"id":"5220002","name":"파우스트","level_before":50,"level":55,"acc_before":73.32,"acc":73.32},
 {"id":"9500150","name":"아이스 골렘","level_before":60,"level":60,"acc_before":91.65,"acc":87.984},
 {"id":"9300119","name":"데비존","level_before":60,"level":70,"acc_before":80.652,"acc":80.652},
 {"id":"9300039","name":"파파픽시","level_before":65,"level":74,"acc_before":65.988,"acc":65.988},
 {"id":"9300140","name":"화난 프랑켄로이드","level_before":80,"level":84,"acc_before":179.634,"acc":120.978},
 {"id":"9500177","name":"대왕지네","level_before":50,"level":50,"acc_before":0,"acc":98.982},
 {"id":"8800113","name":"카오스 푼코","level_before":67,"level":66,"acc_before":135.642,"acc":135.642}
 ]';
 r jsonb; m public.catalog_monsters; manual jsonb; dup public.catalog_monsters; keep public.catalog_monsters; reason text;
 merges constant jsonb:='[{"dup":"9300152","keep":"9300140","name":"화난 프랑켄로이드"},{"dup":"9300151","keep":"9300139","name":"프랑켄로이드"}]';
begin
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='catalog_monsters' and column_name='deleted_at')
  then raise exception 'sql/071 을 먼저 실행해 주세요'; end if;
 for r in select * from jsonb_array_elements(rows) loop
  select * into m from public.catalog_monsters where source_id=r->>'id' and deleted_at is null for update;
  if not found then raise exception '몬스터 %(%)이 도감에 없습니다', r->>'name', r->>'id'; end if;
  if m.name<>r->>'name' then raise exception '몬스터 % 이름이 예상과 다릅니다: %', r->>'id', m.name; end if;
  manual:=coalesce(case when jsonb_typeof(m.source_data->'manual_edit')='object' then m.source_data->'manual_edit' end,'{}'::jsonb);
  -- 이미 바뀌어 있으면 건너뜀(다시 실행)
  continue when m.level=(r->>'level')::integer and m.required_accuracy=(r->>'acc')::numeric
   and m.accuracy_reference_level=(r->>'level')::integer
   and manual->'required_accuracy'=r->'acc' and manual->'accuracy_reference_level'=r->'level';
  if m.level<>(r->>'level_before')::integer and m.level<>(r->>'level')::integer then
   raise exception '% 레벨이 예상과 다릅니다: %', m.name, m.level; end if;
  if m.required_accuracy is distinct from (r->>'acc_before')::numeric and m.required_accuracy is distinct from (r->>'acc')::numeric then
   raise exception '% 필요 명중이 예상과 다릅니다: %', m.name, m.required_accuracy; end if;
  update public.catalog_monsters set
   level=(r->>'level')::integer,
   required_accuracy=(r->>'acc')::numeric,
   accuracy_reference_level=(r->>'level')::integer,
   source_data=source_data||jsonb_build_object('manual_edit',manual||jsonb_build_object(
    'required_accuracy',r->'acc','accuracy_reference_level',r->'level'))
  where id=m.id;
  select * into m from public.catalog_monsters where id=m.id;
  if m.level<>(r->>'level')::integer or m.required_accuracy<>(r->>'acc')::numeric or m.accuracy_reference_level<>(r->>'level')::integer
   then raise exception '% 값이 바뀌지 않았습니다', m.name; end if;
 end loop;

 -- 같은 몬스터 둘 → 하나(남길 쪽은 그대로, 다른 쪽은 숨김)
 for r in select * from jsonb_array_elements(merges) loop
  select * into keep from public.catalog_monsters where source_id=r->>'keep' and deleted_at is null;
  if not found then raise exception '남길 %(%)가 없습니다', r->>'name', r->>'keep'; end if;
  if keep.name<>r->>'name' then raise exception '% 이름이 예상과 다릅니다: %', r->>'keep', keep.name; end if;
  select * into dup from public.catalog_monsters where source_id=r->>'dup' for update;
  if not found then raise exception '%(%)가 없습니다', r->>'name', r->>'dup'; end if;
  if dup.name<>r->>'name' then raise exception '% 이름이 예상과 다릅니다: %', r->>'dup', dup.name; end if;
  continue when dup.deleted_at is not null;
  if exists(select 1 from public.catalog_monster_drops where monster_id=dup.id) then raise exception '% 에 드랍이 있습니다', r->>'dup'; end if;
  if to_regclass('public.catalog_map_monsters') is not null and exists(select 1 from public.catalog_map_monsters where monster_id=dup.id)
   then raise exception '% 가 나오는 맵이 있습니다', r->>'dup'; end if;
  if exists(select 1 from public.catalog_monsters where image_link_monster_id=dup.id) then raise exception '% 그림을 이어 쓰는 몬스터가 있습니다', r->>'dup'; end if;
  reason:=format('%s(%s)와 같은 몬스터라 하나로 합침',r->>'name',r->>'keep');
  update public.catalog_monsters set deleted_at=now(), deleted_reason=reason where id=dup.id;
  -- 공개 이력 트리거는 삭제 칸을 기록하지 않으므로 한 건을 직접 남긴다(071 과 같은 모양).
  insert into public.catalog_changes(entity_type,entity_id,entity_name,operation,changes,release_label)
  values('monster',dup.id,dup.name,'UPDATE',
   jsonb_build_object('deleted',jsonb_build_object('before',false,'after',true),
    'deleted_reason',jsonb_build_object('before',null,'after',reason)),'운영자 몬스터 삭제');
  update public.catalog_revision set revision=revision+1,updated_at=now() where singleton;
 end loop;
end $$;

-- 결과 확인: 바꾼 몬스터 27마리와 남긴·숨긴 프랑켄로이드 4마리
select source_id,name,level,required_accuracy,accuracy_reference_level,deleted_at is not null as hidden
from public.catalog_monsters
where source_id in ('9300152','9300151','9300139',
 '3230400','5130101','8160000','8820003','8820004','8820005','8820006','8820002','9300274','9500144','9500151','9500152','9500153','9500154','9500143','9500145','9500146','9500148','4220000','9500149','5220002','9500150','9300119','9300039','9300140','9500177','8800113'
)
order by level,name;
commit;
