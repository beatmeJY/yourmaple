-- 092: "저주받은 인형 모으기" 연속 퀘스트 바로잡기(2026-12-07 사용자 요청: 100개부터 1000개까지 단계별 보상이 없음).
-- 원인: 수집 자료가 다섯 퀘스트(2024~2028)를 2024 한 줄로 합쳐 완료 조건에 100·200·400·600·1000개를 모두 넣고 보상은 첫 단계 것만 남겼다.
--       2025~2028 은 수집 목록에 처음부터 없었다(퀘스트 검토함 "빠진 퀘스트"에 있음).
-- 바로잡기(공개 게임 데이터 v83 기준, 메이플랜드 값은 확인 전):
--   2024 저주받은 인형 100개 모으기  조건 100개만 · 다음 2025
--   2025 저주받은 인형 200개 모으기  EXP 10,000 · 가넷의 원석 10 + 보석 원석 6종 중 하나 10
--   2026 저주받은 인형 400개 모으기  EXP 15,000 · 금·다이아몬드의 원석 중 하나 5
--   2027 저주받은 인형 600개 모으기  EXP 20,000 · 장갑 민첩 주문서 60%·10% 중 하나
--   2028 저주받은 인형 1000개 모으기 EXP 30,000 · 직업에 맞는 투구 하나
-- 모두 source 'operator' 로 두어 수집 자료를 다시 등록해도 조건·보상이 유지된다(2025~2028 의 선행 연결도 남아 연속 퀘스트로 묶인다).
-- 091 다음에 실행. 다시 실행해도 같은 결과(이미 맞으면 바꾸지 않고 이력도 남기지 않음).
begin;

do $$
declare
  npc constant jsonb := '{"id": 1032101, "n": "요정 로웬", "v": "gms/83"}';
  doll constant text := '4000031';
  steps constant jsonb := '[
    {"id": 2025, "name": "저주받은 인형 200개 모으기", "count": 200, "exp": 10000, "method": "random", "pre": 2024, "next": 2026,
     "rewards": [{"i": "4020000", "c": 10, "n": "가넷의 원석", "v": "gms/83"},
                 {"i": "4020001", "c": 10, "n": "자수정의 원석", "v": "gms/83", "r": 1}, {"i": "4020002", "c": 10, "n": "아쿠아마린의 원석", "v": "gms/83", "r": 1},
                 {"i": "4020003", "c": 10, "n": "에메랄드의 원석", "v": "gms/83", "r": 1}, {"i": "4020004", "c": 10, "n": "오팔의 원석", "v": "gms/83", "r": 1},
                 {"i": "4020005", "c": 10, "n": "사파이어의 원석", "v": "gms/83", "r": 1}, {"i": "4020006", "c": 10, "n": "토파즈의 원석", "v": "gms/83", "r": 1}]},
    {"id": 2026, "name": "저주받은 인형 400개 모으기", "count": 400, "exp": 15000, "method": "random", "pre": 2025, "next": 2027,
     "rewards": [{"i": "4010006", "c": 5, "n": "금의 원석", "v": "gms/83", "r": 1}, {"i": "4020007", "c": 5, "n": "다이아몬드의 원석", "v": "gms/83", "r": 1}]},
    {"id": 2027, "name": "저주받은 인형 600개 모으기", "count": 600, "exp": 20000, "method": "random", "pre": 2026, "next": 2028,
     "rewards": [{"i": "2040801", "c": 1, "n": "장갑 민첩 주문서 60%", "v": "gms/83", "r": 1}, {"i": "2040802", "c": 1, "n": "장갑 민첩 주문서 10%", "v": "gms/83", "r": 1}]},
    {"id": 2028, "name": "저주받은 인형 1000개 모으기", "count": 1000, "exp": 30000, "method": "fixed", "pre": 2027, "next": null,
     "rewards": [{"i": "1002021", "c": 1, "n": "스틸 노르만 헬름", "v": "gms/83", "j": 1}, {"i": "1002154", "c": 1, "n": "다크 길티언", "v": "gms/83", "j": 1},
                 {"i": "1002170", "c": 1, "n": "다크 크라페", "v": "gms/83", "j": 1}, {"i": "1002185", "c": 1, "n": "다크 필퍼", "v": "gms/83", "j": 1},
                 {"i": "1002628", "c": 1, "n": "레드 로얄미스티", "v": "gms/83", "j": 1}]}
  ]';
  s jsonb; q public.catalog_quests; after public.catalog_quests; cond jsonb; nexts integer[]; diff jsonb; change_no bigint; touched boolean := false;
begin
  -- 1) 2024: 완료 조건을 100개 하나만, 다음 퀘스트에 2025.
  select * into q from public.catalog_quests where source_id = 2024 for update;
  if not found then raise exception '퀘스트 2024(저주받은 인형 100개 모으기)가 없습니다. 퀘스트 자료를 먼저 등록해 주세요'; end if;
  cond := coalesce((select jsonb_agg(e) from jsonb_array_elements(q.conditions) e where not (e->>'i' = doll and (e->>'c')::numeric <> 100)), '[]');
  if not exists (select 1 from jsonb_array_elements(cond) e where e->>'i' = doll) then
    cond := cond || jsonb_build_array(jsonb_build_object('i', doll, 'c', 100, 'n', '저주받은 인형', 'v', 'gms/83'));
  end if;
  nexts := (select array_agg(distinct x order by x) from unnest(q.next_quests || 2025) x);
  diff := '{}';
  if q.conditions is distinct from cond then diff := diff || jsonb_build_object('conditions', jsonb_build_object('before', q.conditions, 'after', cond)); end if;
  if q.next_quests is distinct from nexts then diff := diff || jsonb_build_object('next_quests', jsonb_build_object('before', to_jsonb(q.next_quests), 'after', to_jsonb(nexts))); end if;
  if diff <> '{}' then
    update public.catalog_quests set conditions = cond, next_quests = nexts, source = 'operator' where id = q.id returning * into after;
    insert into public.catalog_changes(entity_type, entity_id, entity_name, operation, changes, release_label)
    values ('quest', q.id, q.name, 'UPDATE', diff, '저주받은 인형 연속 퀘스트 바로잡기(092)') returning id into change_no;
    insert into catalog_import_private.change_backups(change_id, table_name, old_row, new_row) values (change_no, 'catalog_quests', to_jsonb(q), to_jsonb(after));
    touched := true;
  end if;

  -- 2) 2025~2028: 없으면 새로 넣고, 있으면 선행·다음 연결만 맞춘다(관리자가 고친 값은 그대로).
  for s in select * from jsonb_array_elements(steps) loop
    select * into q from public.catalog_quests where source_id = (s->>'id')::int for update;
    if not found then
      insert into public.catalog_quests(source_id, name, min_level, jobs, reward_exp, start_npc, end_npc, start_map, end_map, region, region_group,
        conditions, reward_method, reward_items, prerequisites, next_quests, source)
      values ((s->>'id')::int, s->>'name', 35, '{}', (s->>'exp')::bigint, npc, npc, 101000000, 101000000, '엘리니아', '빅토리아 아일랜드',
        jsonb_build_array(jsonb_build_object('i', doll, 'c', (s->>'count')::int, 'n', '저주받은 인형', 'v', 'gms/83')),
        s->>'method', s->'rewards', array[(s->>'pre')::int],
        case when s->>'next' is null then '{}'::integer[] else array[(s->>'next')::int] end, 'operator')
      returning * into after;
      insert into public.catalog_changes(entity_type, entity_id, entity_name, operation, changes, release_label)
      values ('quest', after.id, after.name, 'INSERT', jsonb_build_object('name', jsonb_build_object('before', null, 'after', after.name),
        'reward_exp', jsonb_build_object('before', null, 'after', after.reward_exp)), '저주받은 인형 연속 퀘스트 바로잡기(092)') returning id into change_no;
      insert into catalog_import_private.change_backups(change_id, table_name, old_row, new_row) values (change_no, 'catalog_quests', null, to_jsonb(after));
      touched := true;
    else
      nexts := case when s->>'next' is null then q.next_quests else (select array_agg(distinct x order by x) from unnest(q.next_quests || (s->>'next')::int) x) end;
      if not ((s->>'pre')::int = any(q.prerequisites)) or q.next_quests is distinct from nexts then
        update public.catalog_quests set prerequisites = (select array_agg(distinct x order by x) from unnest(q.prerequisites || (s->>'pre')::int) x),
          next_quests = nexts where id = q.id returning * into after;
        insert into public.catalog_changes(entity_type, entity_id, entity_name, operation, changes, release_label)
        values ('quest', q.id, q.name, 'UPDATE', jsonb_build_object('prerequisites', jsonb_build_object('before', to_jsonb(q.prerequisites), 'after', to_jsonb(after.prerequisites)),
          'next_quests', jsonb_build_object('before', to_jsonb(q.next_quests), 'after', to_jsonb(after.next_quests))), '저주받은 인형 연속 퀘스트 바로잡기(092)') returning id into change_no;
        insert into catalog_import_private.change_backups(change_id, table_name, old_row, new_row) values (change_no, 'catalog_quests', to_jsonb(q), to_jsonb(after));
        touched := true;
      end if;
    end if;
  end loop;

  -- 3) 퀘스트 검토함의 같은 "빠진 퀘스트" 항목은 반영한 것으로 닫는다(검토함 표가 있을 때만).
  if to_regclass('public.catalog_quest_reviews') is not null then
    update public.catalog_quest_reviews r set status = 'applied', decided_at = now(), updated_at = now(),
      decided = jsonb_build_object('name', (select name from public.catalog_quests where source_id = r.source_id), 'by', '092')
    where r.kind = 'missing' and r.status = 'open' and r.source_id in (2025, 2026, 2027, 2028)
      and exists (select 1 from public.catalog_quests where source_id = r.source_id);
  end if;

  if touched then update public.catalog_revision set revision = revision + 1, updated_at = now() where singleton; end if;
end $$;

insert into catalog_import_private.completed_migrations(name) values ('092_catalog_quest_cursed_dolls') on conflict do nothing;
commit;

-- 확인: 2024~2028 다섯 개가 한 묶음(연속 5)이고 조건이 단계마다 하나인지.
select q.source_id, q.name, q.reward_exp, jsonb_array_length(q.conditions) as conditions, q.conditions->0->>'c' as dolls,
  jsonb_array_length(q.reward_items) as rewards, q.prerequisites, q.next_quests, m.root, m.step, m.size
from public.catalog_quests q left join public.catalog_quest_chain_members m on m.source_id = q.source_id
where q.source_id between 2024 and 2028 order by q.source_id;
