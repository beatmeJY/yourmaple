-- 110: 위험한 던전! <3-좀비버섯>(2107, 99마리) 다음이 위험한 던전!! <3-좀비버섯>(2113, 999마리)이 되게 바로잡는다.
-- 2026-12-10 사용자 제보: 좀비버섯 퀘스트가 999 퀘스트로 이어지지 않고 뿔버섯 묶음과 엮여 있음.
-- 원인: 2107·2113 사이 선행/다음 칸이 비어 있었고, 칭호 퀘스트 '끝없는 도전가'(29509)가 2105·2106·2107 을 모두 선행으로 가져
--   연속 퀘스트 묶음(091)이 뿔버섯(2106→2112)·좀비버섯(2107)·29509 를 한 묶음으로 만들었다.
-- 바꾸는 것: 2107 다음 [2113], 2113 선행 [2107], 초록버섯 21105→2111(수집 자료의 99 퀘스트 번호가 21105)·커즈아이 2109→2115 도 같은 방식(2026-12-10 사용자 요청), 2106 다음 [2112](29509 뺌), 29509 선행 비움(칭호 퀘스트라 이어지는 이야기가 아님).
-- 바뀐 퀘스트는 source 를 operator 로 둬 다시 등록해도 유지된다. 이력·원래 행 보관. 077·091 이후 실행, 여러 번 실행해도 같다.
begin;
do $q110$
declare
  want jsonb := '[{"id":2107,"next":[2113]},{"id":2113,"pre":[2107]},{"id":2106,"next":[2112]},{"id":29509,"pre":[]},{"id":21105,"next":[2111]},{"id":2111,"pre":[21105]},{"id":2109,"next":[2115]},{"id":2115,"pre":[2109]}]';
  w jsonb; q public.catalog_quests; after public.catalog_quests; pre int[]; nxt int[]; diff jsonb; change_no bigint; touched boolean := false;
begin
  for w in select * from jsonb_array_elements(want) loop
    select * into q from public.catalog_quests where source_id = (w->>'id')::int and deleted_at is null for update;
    if not found then raise exception '퀘스트 %이(가) 없습니다.', w->>'id'; end if;
    pre := case when w ? 'pre' then array(select jsonb_array_elements_text(w->'pre')::int) else q.prerequisites end;
    nxt := case when w ? 'next' then array(select jsonb_array_elements_text(w->'next')::int) else q.next_quests end;
    diff := '{}';
    if q.prerequisites is distinct from pre then diff := diff || jsonb_build_object('prerequisites', jsonb_build_object('before', to_jsonb(q.prerequisites), 'after', to_jsonb(pre))); end if;
    if q.next_quests is distinct from nxt then diff := diff || jsonb_build_object('next_quests', jsonb_build_object('before', to_jsonb(q.next_quests), 'after', to_jsonb(nxt))); end if;
    if diff = '{}' then continue; end if;
    update public.catalog_quests set prerequisites = pre, next_quests = nxt, source = 'operator' where id = q.id returning * into after;
    insert into public.catalog_changes(entity_type, entity_id, entity_name, operation, changes, release_label)
    values ('quest', q.id, q.name, 'UPDATE', diff, '좀비버섯 연속 퀘스트 바로잡기(110)') returning id into change_no;
    insert into catalog_import_private.change_backups(change_id, table_name, old_row, new_row) values (change_no, 'catalog_quests', to_jsonb(q), to_jsonb(after));
    touched := true;
  end loop;
  if touched then update public.catalog_revision set revision = revision + 1, updated_at = now() where singleton; end if;
end $q110$;
commit;
