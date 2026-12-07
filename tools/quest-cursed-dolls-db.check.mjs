// node tools/quest-cursed-dolls-db.check.mjs — sql/092(저주받은 인형 연속 퀘스트 바로잡기)를 PGlite 로 확인한다.
import assert from "node:assert/strict";
import fs from "node:fs";

const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
// 운영과 같은 칸만 흉내(077·079·081 일부, 091 묶음 표가 쓰는 표)
await db.exec(`create role anon; create role authenticated; create schema catalog_import_private;
create table catalog_import_private.completed_migrations(name text primary key);
create table catalog_import_private.change_backups(change_id bigint, table_name text, old_row jsonb, new_row jsonb);
create schema auth; create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
create table public.characters(id uuid primary key); create table public.character_catalog_quests(character_id uuid, quest_source_id integer);
create table public.catalog_revision(singleton boolean primary key, revision bigint, updated_at timestamptz); insert into public.catalog_revision values(true, 1, now());
create table public.catalog_changes(id bigserial primary key, entity_type text, entity_id uuid, entity_name text, operation text, changes jsonb, release_label text);
create table public.catalog_quest_reviews(id uuid primary key default gen_random_uuid(), source_id integer, kind text, status text default 'open', data jsonb default '{}', decided jsonb, decided_at timestamptz, updated_at timestamptz);
create table public.catalog_quests(id uuid primary key default gen_random_uuid(), source_id integer unique, name text, min_level int, max_level int, jobs int[] default '{}',
  reward_exp bigint, reward_meso bigint, reward_fame int, start_npc jsonb, end_npc jsonb, start_map int, end_map int, region text, region_group text,
  start_text text, progress_text text, complete_text text, conditions jsonb default '[]', reward_method text, reward_items jsonb default '[]',
  prerequisites int[] default '{}', next_quests int[] default '{}', source text default 'collected', deleted_at timestamptz);
-- 운영에 들어 있는 모양: 2024 한 줄에 조건 다섯 개
insert into public.catalog_quests(source_id, name, min_level, reward_exp, reward_meso, region, conditions, reward_method, reward_items) values
 (2024, '저주받은 인형 100개 모으기', 35, 6000, 0, '엘리니아',
  '[{"i":"4000031","c":100,"n":"저주받은 인형"},{"i":"4000031","c":200,"n":"저주받은 인형"},{"i":"4000031","c":400,"n":"저주받은 인형"},{"i":"4000031","c":600,"n":"저주받은 인형"},{"i":"4000031","c":1000,"n":"저주받은 인형"}]',
  'random', '[{"i":"4010000","c":7,"n":"청동의 원석","r":1}]'),
 (9, '다른 퀘스트', 10, 100, 0, '헤네시스', '[]', null, '[]');
insert into public.catalog_quest_reviews(source_id, kind) values (2025,'missing'),(2026,'missing'),(2027,'missing'),(2028,'missing'),(3000,'missing');`);
await db.exec(fs.readFileSync("sql/091_catalog_quest_chains.sql", "utf8"));
const sql = fs.readFileSync("sql/092_catalog_quest_cursed_dolls.sql", "utf8");
await db.exec(sql);

const rows = (await db.query("select source_id, name, reward_exp, conditions, reward_method, reward_items, prerequisites, next_quests, source from catalog_quests where source_id between 2024 and 2028 order by source_id")).rows;
assert.deepEqual(rows.map(r => r.source_id), [2024, 2025, 2026, 2027, 2028]);
assert.deepEqual(rows.map(r => r.conditions.map(c => c.c)), [[100], [200], [400], [600], [1000]], "단계마다 조건 하나");
assert.deepEqual(rows.map(r => Number(r.reward_exp)), [6000, 10000, 15000, 20000, 30000]);
assert.deepEqual(rows.map(r => r.reward_items.length), [1, 7, 2, 2, 5], "2024 보상은 그대로, 나머지는 원본 보상");
assert.deepEqual(rows.map(r => r.reward_method), ["random", "random", "random", "random", "fixed"]);
assert.ok(rows[4].reward_items.every(x => x.j === 1), "1000개 보상은 직업별");
assert.deepEqual(rows.map(r => r.prerequisites), [[], [2024], [2025], [2026], [2027]]);
assert.deepEqual(rows.map(r => r.next_quests), [[2025], [2026], [2027], [2028], []]);
assert.ok(rows.every(r => r.source === "operator"), "다시 등록해도 남게 관리자 값");
assert.equal(rows[1].name, "저주받은 인형 200개 모으기");
// 연속 퀘스트 한 묶음(트리거로 다시 만들어짐)
const chain = (await db.query("select source_id, root, step, size from catalog_quest_chain_members where source_id between 2024 and 2028 order by source_id")).rows;
assert.deepEqual(chain.map(r => [r.root, r.step, r.size]), [[2024, 0, 5], [2024, 1, 5], [2024, 2, 5], [2024, 3, 5], [2024, 4, 5]]);
// 검토함 빠진 퀘스트 4개는 닫히고 다른 항목은 그대로
const reviews = (await db.query("select source_id, status from catalog_quest_reviews order by source_id")).rows;
assert.deepEqual(reviews.map(r => r.status), ["applied", "applied", "applied", "applied", "open"]);
const changes = (await db.query("select count(*)::int n from catalog_changes")).rows[0].n;
assert.equal(changes, 5, "2024 수정 1건 + 추가 4건");
assert.equal((await db.query("select count(*)::int n from catalog_import_private.change_backups")).rows[0].n, 5);
const rev = (await db.query("select revision::int r from catalog_revision")).rows[0].r;

// 다시 실행해도 바뀌는 것·이력 없음
await db.exec(sql);
assert.equal((await db.query("select count(*)::int n from catalog_changes")).rows[0].n, changes);
assert.equal((await db.query("select revision::int r from catalog_revision")).rows[0].r, rev);
assert.equal((await db.query("select count(*)::int n from catalog_quests")).rows[0].n, 6);

// 수집 자료를 다시 등록하는 것처럼 2024 를 덮어써도(관리자 값이라 조건 유지, 다음 칸만 비워짐) 묶음은 2025 의 선행으로 남는다
await db.exec(`update catalog_quests set next_quests='{}', prerequisites='{}' where source_id=2024`);
assert.equal((await db.query("select count(*)::int n from catalog_quest_chain_members where root=2024")).rows[0].n, 5);

// 관리자가 이미 고친 2026 이 있어도 값은 건드리지 않고 연결만 맞춘다
await db.exec(`update catalog_quests set reward_exp=1, prerequisites='{}', next_quests='{}' where source_id=2026`);
await db.exec(sql);
const r2026 = (await db.query("select reward_exp::int e, prerequisites, next_quests from catalog_quests where source_id=2026")).rows[0];
assert.deepEqual([r2026.e, r2026.prerequisites, r2026.next_quests], [1, [2025], [2027]]);

// 2024 가 없으면 멈춘다(아무것도 넣지 않음)
const db2 = new PGlite();
await db2.exec(`create schema catalog_import_private; create table catalog_import_private.completed_migrations(name text primary key);
create table catalog_import_private.change_backups(change_id bigint, table_name text, old_row jsonb, new_row jsonb);
create table public.catalog_revision(singleton boolean primary key, revision bigint, updated_at timestamptz);
create table public.catalog_changes(id bigserial primary key, entity_type text, entity_id uuid, entity_name text, operation text, changes jsonb, release_label text);
create table public.catalog_quests(id uuid primary key default gen_random_uuid(), source_id integer unique, name text, min_level int, max_level int, jobs int[] default '{}',
  reward_exp bigint, start_npc jsonb, end_npc jsonb, start_map int, end_map int, region text, region_group text, conditions jsonb default '[]', reward_method text,
  reward_items jsonb default '[]', prerequisites int[] default '{}', next_quests int[] default '{}', source text default 'collected');
create table public.catalog_quest_chain_members(source_id int);`);
await assert.rejects(db2.exec(sql), /2024/);
await db2.exec("rollback");
assert.equal((await db2.query("select count(*)::int n from catalog_quests")).rows[0].n, 0);
console.log("quest-cursed-dolls-db check 통과");
