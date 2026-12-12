# 스프링 서버 이전 목록

2026-11-01 (Claude) 사용자 요청으로 만들었다 [진술]. Your Maple은 지금 브라우저 + Supabase(Postgres·인증·저장소)만으로 돌아가서, 서버에서 해야 할 일이 DB 함수·트리거·예약 작업·Edge Function에 흩어져 있다. 나중에 스프링 서버로 옮길 때 빠뜨리지 않도록 **어디에 무엇이 있는지**를 한곳에 적는다.

- 원칙: 화면 규칙·계산은 지금처럼 `js/*-calc.js`에 두고, **여러 행을 한 번에 바꾸는 작업·관리자 권한이 필요한 작업·예약 작업**을 스프링으로 옮긴다. 데이터 무결성 제약(본인 행만, 계정과 캐릭터 연결 확인)은 DB에 남겨도 된다.
- 새 서버 작업을 DB 함수·트리거·Edge Function으로 만들면 **이 문서에 한 줄 추가**한다. 옮긴 항목은 지우지 말고 "이전 완료"와 날짜를 적는다.
- 위치 표기: `sql/NNN`은 그 함수를 마지막으로 정의한 파일까지 함께 적는다. 운영 DB 기준은 가장 마지막 파일이다.

## 1. 먼저 옮길 것 (서버 작업·비즈니스 로직)

| # | 기능 | 지금 위치 | 하는 일 | 호출하는 곳 | 옮길 때 메모 |
| --- | --- | --- | --- | --- | --- |
| 1 | 탈퇴 계정 삭제 | Edge Function `supabase/functions/purge-account-deletions`(`purge.js`), 예약 `sql/056`(pg_cron→pg_net, Vault `project_url`·`cron_secret`, 함수 비밀 `CRON_SECRET`, Verify JWT 끔) | 7일 유예가 지난 계정: 얼굴 이미지 파일을 Storage API로 삭제 → 인증 계정 삭제(기록 cascade) → 고아 이미지 폴더 정리 | 매일 03:00 UTC(한국 정오) pg_cron | 스프링 `@Scheduled` + Supabase Admin API(deleteUser)·Storage API. 검사 `purge.check.mjs`의 경우를 그대로 옮긴다. 옮긴 뒤 cron 작업 `yourmaple-purge-account-deletions`·Edge Function·Vault 비밀·함수 비밀 `CRON_SECRET` 정리 |
| 2 | 탈퇴 신청·취소 | 표 `account_deletions` + 트리거 `account_deletions_fix_times`(`sql/036`) | 신청 시각·삭제 예정 시각(7일 뒤)을 서버가 정함 | `js/account.js`(insert/delete) | 스프링 API로 신청·취소, 삭제 예정 시각은 서버가 계산. 예전 `purge_account_deletions()`(`sql/036`, 이미지 파일을 남기는 SQL 삭제)는 `sql/056`에서 실행 권한을 막아 둠 → 이전 때 함수 삭제. `delete_my_account()`(`sql/035`, 즉시 삭제)도 권한 회수 상태 → 삭제 |
| 3 | 거래 저장·마지막 저장 취소 | `replace_my_trades_v2`(`sql/038`), `replace_my_trades`(`sql/037`) | 매수·매도·합산을 한 트랜잭션으로 바꾸고, 바로 앞 저장을 되돌림(충돌 확인 포함) | `js/pages/trades.js` | 스프링 트랜잭션 서비스. 충돌(그 사이 다른 곳에서 바뀜) 처리와 실제 옵션 분리 규칙 유지(`docs/shared-catalog.md`) |
| 4 | 운영자 몬스터 엑셀 등록 | `can_import_catalog_monsters`·`import_catalog_monsters`(`sql/039`·`040`·`046`), 비공개 운영자 표 | 지정 운영자만 몬스터 신규 추가, 동일·충돌은 보존 | `js/monster-import.js` | 스프링 관리자 API + 운영자 권한. 운영자 계정 식별 정보는 공개 저장소에 두지 않는다 |
| 5 | 도감 일괄 등록·변경 확인 | `import_catalog_batch`·`assert_catalog_release`(`sql/043`→`046`→`047`→`049`), 비공개 도구 `agent-context/projects/yourmaple/catalog-tools/` | 수집 자료를 외부 ID 기준으로 추가·갱신, 바뀐 내용만 반영, 반영 전 운영 DB가 기준과 같은지 확인 | 운영자 SQL·비공개 도구 | 스프링 배치. 수집처 이름·주소를 공개 저장소에 쓰지 않는 규칙 유지(AGENTS 6절). `scrub_json`(`sql/049`·`050`, 외부 링크·페이지 버튼 글자 정리)을 같은 규칙으로 옮긴다 |
| 6 | 도감 정규화 | 트리거 `catalog_item_columns`·`catalog_item_relations`(`sql/044`→`049`·`050`), `catalog_monster_columns`(`sql/052`), `catalog_import_private.monster_stat` | 원문(source_data)에서 분류·착용 조건·옵션 범위·직업·몬스터 전투 수치를 정식 컬럼·관계표로 풀기 | 도감 표 쓰기 때 자동 | 5번 배치 안에서 저장 전에 계산하도록 옮기면 트리거를 없앨 수 있다 |
| 7 | 도감 변경 이력 | 트리거 `record_catalog_change`(`sql/047`→`049`→`052`), 표 `catalog_changes`, 비공개 `change_backups` | 도감이 바뀔 때 공개 이력·비공개 원문 저장, 리비전 올리기 | 도감 표 쓰기 때 자동 | 5번 배치가 이력을 직접 남기도록. 공개 이력에서 숨기는 항목(source_url 등) 유지 |

- 2026-11-01 (Codex) 비공개 도감 검토 추가: `sql/057`의 `can_review_catalog`, `catalog_review_list/detail/save`, `catalog_review_private.reviewer/items/edits` → Spring 운영자 권한·검토 API와 트랜잭션으로 이전. 검증된 Google identity 연결·729개 비공개 범위·revision 충돌·비공개 수정 이력을 유지하고 공개 도감 반영은 별도 승인으로 둡니다. 호출은 `js/catalog-review.js`, `js/pages/catalog-review.js`입니다. [실측]

- 2026-11-09 (Codex) 몬스터파크 공통 구역 경험치(`sql/067`) → 공개 조회와 운영자 전용 수정 API로 이전. 기존 검증된 운영자 권한 및 세 구역 일괄 저장 유지. [문서]

## 2. 조회 API (옮기면 좋은 것)

| 기능 | 지금 위치 | 메모 |
| --- | --- | --- |
| 아이템 검색 | `catalog_search_items`(`sql/047`→`054`→`075`) | 띄어쓰기 무시·글자 순서·별명(`catalog_search_aliases`) 규칙. 화면 쪽 같은 규칙 `js/search-match.js`(+ check)와 반드시 맞춘다. 075부터 종류·직업 5개·부위 분류와 칩 개수(`catalog_item_kind`·`catalog_item_part`, 화면 규칙 `js/equipment-groups.js`) |
| 맵 검색·상세·몬스터의 맵 | `catalog_search_maps`·`catalog_map_detail`·`catalog_monster_maps`(`sql/076`) | 지우지 않은 도감 몬스터가 나오는 맵만 공개. 맵 표 `catalog_maps`·연결 `catalog_map_monsters`(수집 `collected`·관리자 `operator`) |
| 맵 이름 수정(관리자) | `catalog_map_edit_save`(`sql/076`) | `can_review_catalog` 검사·버전 충돌(40001)·`catalog_changes` 에 `map` 이력·이름 출처 `operator` 로 바꿔 다시 수집해도 유지 |
| 맵 연결 맞추기(수집) | `catalog_import_private.sync_map_monsters()`(`sql/076`) | 비공개 `map_links_in` 에 넣은 수집 연결만 다시 맞춤(관리자 연결은 그대로) |
| 퀘스트 검색·상세 | `catalog_search_quests`·`catalog_quest_detail`(`sql/077`) | 공개 읽기. 상세는 조건·보상 아이템·몬스터를 번호로 도감과 잇고(지운 몬스터 제외), 시작·완료 맵·선행/다음 퀘스트 이름을 붙임 |
| NPC 검색·상세·맵의 NPC | `catalog_search_npcs`·`catalog_npc_detail`·`catalog_map_detail`의 `npcs`(`sql/102`) | 공개 읽기. NPC 표 `catalog_npcs`, 맵마다 자리 `catalog_maps.npcs`(jsonb). 검색은 맵에 서 있는 NPC 먼저·이름/번호/맵/지역으로, 상세는 서 있는 맵과 시작·완료 퀘스트(지운 퀘스트 제외) |
| 퀘스트 NPC 맞추기(수집) | `catalog_import_private.sync_quest_npcs()`(`sql/102`) | 지우지 않은 퀘스트의 시작·완료 NPC 를 NPC 표에 없을 때만 넣음(이미 있는 이름은 그대로) |
| 퀘스트 수정(관리자) | `catalog_quest_edit_save`(`sql/077`) | 이름·레벨·보상 수치. `can_review_catalog` 검사·버전 충돌(40001)·`catalog_changes` 에 `quest` 이력·`source` 를 `operator` 로 바꿔 다시 등록해도 고친 칸 유지 |
| 퀘스트 NPC·맵 수정(관리자) | `catalog_quest_edit_save` 인자 13개(`sql/080`) | 077 수정에 시작·완료 NPC(`catalog_import_private.quest_npc` 검사)·맵·지역을 더함, 같은 NPC면 그림 버전 유지 |
| 퀘스트 검토함(관리자) | `catalog_quest_review_list`·`catalog_quest_review_decide`(`sql/081`) | 비공개 표 `catalog_quest_reviews`, 경험치·메소 반영(버전·이력·operator), 빠진 퀘스트 추가(INSERT 이력·선행의 다음 칸), 건너뜀·되돌리기 |
| 퀘스트 삭제·복구(관리자) | `catalog_quest_set_deleted`·`catalog_quest_deleted_list`(`sql/079`) | 논리 삭제(`deleted_at`·이유), 공개 읽기 정책이 지운 행을 숨김, 이력 `quest` |
| 퀘스트 조건·보상 수정(관리자) | `catalog_quest_items_save`(`sql/079`) | 항목 검사(`catalog_import_private.quest_entry`)·보상 방식 계산·버전 충돌(40001)·이력·`source='operator'` |
| 몬스터 검색 | `catalog_search_monsters`(`sql/047`→`048`) | 드랍 아이템으로 찾기 포함 |
| 아이템·몬스터 상세 | `catalog_item_detail`(`sql/047`→`049`), `catalog_monster_detail`(`sql/052`) | 공개 응답에 수집 주소를 넣지 않는다 |

호출: `js/catalog-api.js`(`catalogRpc`, 30초 캐시·리비전 확인). 스프링으로 옮기면 캐시를 서버에서 처리할 수 있다.

## 3. DB에 남겨도 되는 것 (무결성·보안)

옮기더라도 DB 제약으로 같이 두면 안전하다. 스프링이 **서비스 키로** DB에 붙으면 RLS를 건너뛰므로 "본인 데이터만" 규칙을 스프링에서도 반드시 검사한다.

- RLS 정책 전체와 도우미 `owns_account`·`owns_character`·`owns_quest`(`sql/002`)
- `assign_user_id`·`touch_updated_at`(`sql/001`, 각 표의 `*_assign_user_id`·`*_touch_updated_at` 트리거)
- `handle_new_user`(`sql/001`, 가입 시 프로필 행 생성) — 가입 처리를 스프링으로 옮기면 함께 옮김
- `enforce_character_account`(`sql/001`·`004`), `check_character_main_hunt`·`check_profile_main_character`(`sql/029`), `check_homework_character`(`sql/030`, 숙제·무릉 기록 표들의 `*_check_character`)
- `valid_item_options`(`sql/038`, 옵션 키·범위 확인)

## 4. 옮길 때 같이 챙길 것

- 비밀: 서비스 키는 스프링 환경 변수로만. 저장소·브라우저·대화에 남기지 않는다.
- 검사: `supabase/functions/purge-account-deletions/purge.check.mjs`, `js/search-match.check.mjs`, 비공개 `catalog-tools/tools/source-scrub-db.check.mjs`(049~055 실데이터 검증)를 스프링 테스트로 옮긴다.
- 정책 문서: 처리 위탁·국외 이전 표에 스프링 서버 호스팅 업체를 추가하고(`privacy.html` 03절), 삭제 주체가 바뀌면 05절 문구를 맞춘다.
- 화면 호출 주소: `rpc(...)`·`from(...)` 직접 호출을 스프링 API로 바꾸는 곳은 `js/account.js`, `js/pages/trades.js`, `js/monster-import.js`, `js/catalog-api.js`.

- 2026-11-01 (Codex) 검토 완료 즉시 공개: `catalog_review_save` 최신 정의 `sql/058` → Spring 관리자 발행 API에서 검토 revision 확인·공용 아이템 upsert·정규화/공개 이력·비공개 감사 이력을 한 트랜잭션으로 이전합니다. `p_publish=false` 초안/구 화면 호환·권한·재시도 멱등성·실패 전체 롤백을 유지합니다. 위 057의 별도 공개 승인 설명은 이 사용자 결정으로 대체합니다. [진술·실측]

- 2026-11-01 (Codex) 검토 목록 삭제/복구: `catalog_review_set_deleted`(`sql/058`) → 관리자 API에서 소프트 삭제·revision·비공개 감사 이력으로 이전, 공개 도감은 삭제하지 않습니다. [실측]

- 2026-11-04 (Codex) 아이템 상세 수정 `catalog_item_edit_detail/save`(`sql/059`) → Spring 관리자 조회/수정 API. Google 운영자 검증·행 버전 충돌(409)·공개 도감/정규화/이력/검토 버전 무효화 한 트랜잭션·UUID/관계 보존·비공개 검토 초안 보존을 유지합니다. 호출 `js/catalog-item-editor.js`, 공개 설명 렌더 `js/catalog-equipment.js`. [실측]

- 2026-11-16 (Claude) 몬스터 상세 수정 `catalog_monster_edit_detail/save`(`sql/069`) → Spring 관리자 조회/수정 API. 관리자 검증·행 버전 충돌(409)·입력 범위(빈칸 null, 이동속도만 음수)·속성 겹침 거절, 수정 전투 수치는 `source_data.manual_edit` 보관(정규화 트리거 `catalog_monster_columns`가 마지막에 덮어씀). 변경 이력 읽기는 관리자만(`catalog_changes` RLS).
- 2026-11-16 (Claude) 몬스터 그림 점검 `catalog_monster_image_audit`·`catalog_monster_set_image`·`catalog_monster_set_image_link`(`sql/070`) → Spring 관리자 API. 관리자 검증, 지금 값과 다르면 거절(409), 그림 주소는 https만, 자기 자신·그림 없는 몬스터 연결 거절, 연결 변경은 이력 한 건을 직접 남김. 목록 검색(`catalog_search_monsters`)은 이어 둔 몬스터 그림 주소(`image_fallback_url`)를 함께 돌려준다. 원본 그림 API 조회는 브라우저가 직접 한다.
- 2026-11-16 (Claude) 몬스터 논리 삭제 `catalog_monster_set_deleted`·`catalog_monster_deleted_list`(`sql/071`) → Spring 관리자 API. 관리자 검증, 이유 500자, 같은 상태면 무기록, 삭제·복구 이력 한 건. 공개 조회는 지금 RLS(`deleted_at is null`, 드랍은 몬스터가 보일 때만)로 숨기므로 Spring 조회 API는 같은 조건을 쿼리에 넣어야 한다.
- 2026-11-16 (Claude) 몬스터 드랍 수정 `catalog_monster_drops_edit_detail/save`(`sql/072`) → Spring 관리자 조회/저장 API. 관리자 검증, 목록 전체 저장(목록에 없는 드랍 삭제·확률/아이템 변경·새 드랍 `source='operator'` 순번), 드랍 행 해시 버전 충돌(409), 확률 0~100 또는 null(미상)·아이템 존재·다른 몬스터 드랍·중복 id 거절, 바뀐 줄마다 이력(`record_catalog_change` 트리거). 수집 재등록은 `collected` 드랍만 지우므로 운영자 드랍은 남는다.
- 2026-11-23 (Claude) 아이템 설명 정리 `catalog_item_text`·`catalog_item_tidy`·`catalog_item_strip_marks`(`sql/073`)와 정규화 트리거 `catalog_item_columns` → Spring 수집 등록·관리자 저장 때 같은 정리(글자색 기호 제거, 주문서 효과를 기본 옵션·효과 글로 분리, 줄바꿈). 규칙은 `js/item-text.js`와 같고 예시는 `tools/item-text-fixtures.mjs`.

- 2026-11-04 (Codex) 상세 옵션 범위 최신 정의 `sql/060`의 `catalog_item_edit_detail/save`: 범위 전체 전달·최소/기본/최대 검증·빈 범위 제거·0 보존·범위만 수정도 이력 기록. Spring 이전 시 p_ranges 미전달 구 화면 호환과 범위 지원 버전 확인도 유지합니다. [실측]

- 2026-11-04 (Codex) 장비 성장/증가율/공속: 최신 상세 수정 RPC는 SQL062(061 포함), 검토 공개는 SQL062의 catalog_review_save, private valid_draft/effects_with_speed·공격속도 정규화 트리거도 이전 대상입니다. 성장 횟수 NULL/0·고정/퍼센트 분리·숫자 없는 공속은 등급만·구 화면 데이터 손실 방지·검토 보완/공개 교정 이력을 유지합니다. 이력 함수 최신 SQL061은 새 성장 컬럼을 포함합니다. [실측]

- 2026-11-29 (Codex) 맵 검색 `catalog_search_maps`는087부터 몬스터 없는 마을·쉼터도 포함한다. Spring 이전 시 빈 몬스터 배열·0개·null 레벨·몬스터 이름 검색/지역/페이지 나눔을 유지한다. 088은 원본 검증값의 일회성 데이터 보완이며 새 서버 작업은 아니다. [문서·실측]

- 2026-12-07 (Codex) SQL089는 몬스터 없는 맵367곳의 일회성 좌표/포탈 데이터 보정이며 새 서버 작업은 아니다. Spring 이전 시 render 버전의 소수점 허용과 포탈u(위치미검증/그림밖)·c(진행조건)·h(외형)를 그대로 반환하고, 미검증 위치를 강제로 그리지 않는 화면 계약을 유지한다. [문서·실측]

- 2026-12-07 (Claude) 퀘스트 정보 캐릭터별 체크 `sql/090`: 표 `character_catalog_quests`(본인 행 RLS, 본인 캐릭터만 넣는 트리거 `check_catalog_quest_character`)와 목록 함수 `catalog_quest_board`(검색어·레벨·여러 지역·고른 캐릭터 완료 여부·지역별 완료 개수·완료 거르기). Spring 이전 시 지역 순서대로 정렬·비로그인은 모두 안 깬 것으로 돌려주는 규칙을 유지한다.
- 2026-12-07 (Claude) 연속 퀘스트 묶음 `sql/091`: 묶음 표 `catalog_quest_chain_members`와 다시 만들기 함수 `catalog_quest_chains_rebuild`(선행·다음 연결로 묶고 단계 = 가장 긴 선행 경로), `catalog_quests` 변경 트리거 `catalog_quests_chains`, 목록 함수 `catalog_quest_board`를 묶음 단위로 바꿈(첫 퀘스트 지역·하나라도 안 깼으면 안 깬 것·검색에 맞는 퀘스트가 하나라도 있으면 보임), 펼친 목록 함수 `catalog_quest_chain`. Spring 이전 시 퀘스트 저장 뒤 묶음을 다시 계산하는 서비스로 옮긴다.
- 2026-12-07 (Claude) 퀘스트 직업 기준 `sql/093`: 직업 번호 함수 `catalog_quest_job_ids`·퀘스트 판정 `catalog_quest_for_job`(직업 칸 우선, 빈 칸이면 에레브=시그너스·리엔=아란)·본인 캐릭터 직업 번호 `catalog_quest_character_jobs`(security definer), `catalog_quest_board`에 `p_my_job`·지역별/전체 직업 개수, `catalog_quest_chain`에 ok. Spring 이전 시 같은 판정을 서비스로 옮기고 화면 규칙 `js/quest-job-filter.js`와 맞춘다.
- 2026-12-09 (Claude) 퀘스트 목록 완료 조건 `sql/103`: `catalog_quest_board`·`catalog_quest_chain` 이 퀘스트마다 `conditions`(앞 6개, 아이템/몬스터 번호·이름·개수)를 함께 돌려줌(묶음 펼침은 `condition_count` 도). 옮길 때 목록 응답에 같은 칸을 넣는다.
- 2026-12-09 (Claude) NPC 목록 검색 속도 `sql/104`: `catalog_search_npcs` 를 NPC별 맞물린 하위 질의 대신 한 번 모아 붙이는 방식으로(결과 같음). 옮길 때도 맵 자리·퀘스트 수를 미리 모아 두거나 캐시한다.

- 2026-12-09 (Codex) 검토 목록 `catalog_review_list` 최신조회 SQL101: 기본 pending은 공개revision과동일한현재본만제외,수정초안재노출·published필터·페이지분할전필터/집계·운영자권한 유지. 기존 검토 API 이전 때 동일 의미 보존. [실측]

- 2026-12-12 (Codex) 공용 추천 퀘스트 SQL117: money_quest_recommendations_list(비로그인 공개·운영자 전체), money_quest_recommendation_save(운영자 검사·revision 충돌·공개 체크/설명/순서). Spring 이전 시 공개 조회 API와 운영자 수정 API로 나누고, 사용자별 money_quests(SQL116)는 별도로 유지한다. [실측]
