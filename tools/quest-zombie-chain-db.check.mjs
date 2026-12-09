// node tools/quest-zombie-chain-db.check.mjs — sql/110(좀비버섯 연속 퀘스트 바로잡기)를 PGlite 로 확인한다.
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
-- 운영에 들어 있는 모양(2026-12-10 공개 읽기)
insert into public.catalog_quests(source_id, name, min_level, region, prerequisites, next_quests, source) values
 (21105, '위험한 던전! <1-초록버섯>', 15, '슬리피우드', '{}', '{}', 'collected'),
 (2106, '위험한 던전! <2-뿔버섯>', 20, '슬리피우드', '{}', '{2112,29509}', 'collected'),
 (2107, '위험한 던전! <3-좀비버섯>', 22, '슬리피우드', '{}', '{29509}', 'operator'),
 (2112, '위험한 던전!! <2-뿔버섯>', 20, '슬리피우드', '{2106}', '{}', 'collected'),
 (2113, '위험한 던전!! <3-좀비버섯>', 15, '슬리피우드', '{}', '{}', 'operator'),
 (2109, '오염된 던전! <2-커즈아이>', 25, '슬리피우드', '{}', '{}', 'collected'),
 (2111, '위험한 던전!! <1-초록버섯>', 15, '슬리피우드', '{}', '{}', 'operator'),
 (2115, '오염된 던전!! <2-커즈아이>', 25, '슬리피우드', '{}', '{}', 'collected'),
 (29509, '끝없는 도전가', 10, '슬리피우드', '{2105,2106,2107}', '{}', 'collected');`);
await db.exec(fs.readFileSync("sql/091_catalog_quest_chains.sql", "utf8"));
const members = async () => Object.fromEntries((await db.query("select source_id, root, step from catalog_quest_chain_members order by source_id")).rows.map(r => [r.source_id, [r.root, r.step]]));
assert.equal((await members())[2107][0], (await members())[2106][0], "고치기 전: 좀비버섯이 뿔버섯 묶음에 엮여 있음");
const sql = fs.readFileSync("sql/110_quest_zombie_mushroom_chain.sql", "utf8");
await db.exec(sql);
const m = await members();
assert.deepEqual(m[2107], [2107, 0]); assert.deepEqual(m[2113], [2107, 1], "좀비버섯 99 → 999");
assert.deepEqual(m[2106], [2106, 0]); assert.deepEqual(m[2112], [2106, 1], "뿔버섯 99 → 999 따로");
assert.equal(m[29509], undefined, "칭호 퀘스트는 묶음 밖");
assert.deepEqual(m[21105], [2111, 0]); assert.deepEqual(m[2111], [2111, 1], "초록버섯 99 → 999");
assert.deepEqual(m[2109], [2109, 0]); assert.deepEqual(m[2115], [2109, 1], "커즈아이 → !! 커즈아이");
const q = Object.fromEntries((await db.query("select source_id, prerequisites, next_quests, source from catalog_quests")).rows.map(r => [r.source_id, r]));
assert.deepEqual(q[2107].next_quests, [2113]); assert.deepEqual(q[2113].prerequisites, [2107]); assert.deepEqual(q[2106].next_quests, [2112]); assert.deepEqual(q[29509].prerequisites, []);
assert.equal(q[29509].source, "operator");
assert.equal((await db.query("select count(*)::int n from catalog_changes")).rows[0].n, 8);
assert.equal((await db.query("select count(*)::int n from catalog_import_private.change_backups")).rows[0].n, 8);
await db.exec(sql);
assert.equal((await db.query("select count(*)::int n from catalog_changes")).rows[0].n, 8, "다시 실행해도 그대로");
console.log("quest-zombie-chain-db check 통과");
