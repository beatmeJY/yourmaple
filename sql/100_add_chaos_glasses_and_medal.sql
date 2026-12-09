-- SQL Editor 또는 DBeaver 쓰기 연결에서 전체 실행합니다(재실행 가능). 다른 SQL과 순서 무관(061 이후).
-- 도감에 없던 아이템 두 개를 추가합니다(2026-12-09 사용자 요청).
-- 1) 금이 간 안경(외부 ID 1022073, 혼돈의 주문서 자주 쓰는 장비): 공개 게임 데이터(v83·한국판 284 같은 값) 착용 레벨 45, 전 직업, 눈장식,
--    STR·DEX·INT·LUK +1, HP·MP +20, 업그레이드 가능 횟수 3. 메이플랜드 값과 다르면 아이템 수정 창으로 고칩니다. 옵션 범위는 넣지 않습니다(모름).
-- 2) 몬스터 박사의 훈장(외부 ID 1142083): INT +1(사용자 값, 공개 게임 데이터와 같음), 착용 레벨 0, 전 직업, 업그레이드 없음.
--    다른 훈장과 같은 형식(분류 Medal, 그림 GMS 83 주소).
-- 다른 수집 아이템과 같은 형식(source 'collected')으로 넣어 정규화 트리거가 착용 조건·직업·옵션 관계표를 만듭니다.
-- 아이템마다 같은 외부 ID가 이미 있으면 그 아이템은 건너뜁니다.
begin;
select pg_advisory_xact_lock(20261028,43);

do $$ begin
  if exists (select 1 from public.catalog_items where source='collected' and source_id='1022073') then
    return;
  end if;
  perform set_config('yourmaple.release_label', '금이 간 안경 추가', true);
  insert into public.catalog_items(name, category, base_options, requirements, image_url, source, source_id, source_data)
  values (
    '금이 간 안경',
    '장비',
    '{"str":1,"dex":1,"int":1,"luk":1,"hp":20,"mp":20,"remaining_upgrades":3}'::jsonb,
    '{"level":45,"str":0,"dex":0,"int":0,"luk":0,"fame":0,"REQ JOB":"공용","GENDER":"공용"}'::jsonb,
    'https://maplestory.io/api/gms/200/item/1022073/icon?resize=2',
    'collected',
    '1022073',
    jsonb_build_object(
      'categories', jsonb_build_object('대분류', '장비', '중분류', '장신구', '소분류', 'Eye Accessory'),
      'other_effects', '[]'::jsonb,
      'manual_entry', jsonb_build_object('by', 'operator', 'at', '2026-12-09', 'note', '공개 게임 데이터 v83 옵션(사용자 요청)')
    )
  );
end $$;

do $$ begin
  if exists (select 1 from public.catalog_items where source='collected' and source_id='1142083') then
    return;
  end if;
  perform set_config('yourmaple.release_label', '몬스터 박사의 훈장 추가', true);
  insert into public.catalog_items(name, category, base_options, requirements, image_url, source, source_id, source_data)
  values (
    '몬스터 박사의 훈장',
    '장비',
    '{"int":1}'::jsonb,
    '{"level":0,"str":0,"dex":0,"int":0,"luk":0,"fame":0,"REQ JOB":"공용"}'::jsonb,
    'https://maplestory.io/api/GMS/83/item/1142083/icon',
    'collected',
    '1142083',
    jsonb_build_object(
      'categories', jsonb_build_object('대분류', '장비', '중분류', 'Accessory', '소분류', 'Medal'),
      'option_ranges', '{}'::jsonb,
      'other_effects', '[]'::jsonb,
      'manual_entry', jsonb_build_object('by', 'operator', 'at', '2026-12-09', 'note', 'INT +1(사용자 제공, 공개 게임 데이터와 같음)')
    )
  );
end $$;

update public.catalog_revision set revision=revision+1, updated_at=now() where singleton;
insert into catalog_import_private.completed_migrations(name) values('100_add_chaos_glasses_and_medal') on conflict do nothing;
commit;
