// sql/103 검사(PGlite): 퀘스트 목록·묶음 펼치기가 완료 조건(앞 6개, 이름·개수·번호)을 함께 돌려주는지, 093 결과(개수·거르기)는 그대로인지, 다시 실행해도 같은지.
process.on("uncaughtException", (error) => { console.error(error.stack); process.exit(1); });
import fs from "node:fs";
import assert from "node:assert/strict";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
create schema catalog_import_private; create table catalog_import_private.completed_migrations(name text primary key);
create table catalog_import_private.change_backups(change_id bigint, table_name text, old_row jsonb, new_row jsonb);
create table public.jobs(id text primary key, family text not null, rank integer, name text not null unique, color text not null, color_dark text not null, sort_order integer not null);
insert into public.jobs values ('hero','전사',4,'히어로','#dc2626','#f87171',17), ('soul-master','전사',null,'소울마스터','#dc2626','#f87171',61);
create table public.characters(id uuid primary key, user_id uuid not null references auth.users(id), name text, job_id text references public.jobs(id));
alter table public.characters enable row level security;
create policy own on public.characters for select to authenticated using (user_id = auth.uid());
grant select on public.characters to authenticated;
create table public.catalog_revision(singleton boolean primary key, revision bigint, updated_at timestamptz); insert into public.catalog_revision values(true, 7, now());
grant select on public.catalog_revision to anon, authenticated;
create table public.catalog_changes(id bigserial primary key, entity_type text, entity_id uuid, entity_name text, operation text, changes jsonb, release_label text);
create table public.catalog_quests(id uuid primary key default gen_random_uuid(), source_id integer unique not null, name text not null, min_level integer, max_level integer,
  jobs integer[] not null default '{}', reward_exp bigint, reward_meso bigint, region text, start_npc jsonb, end_npc jsonb, conditions jsonb not null default '[]',
  reward_items jsonb not null default '[]', prerequisites integer[] not null default '{}', next_quests integer[] not null default '{}', source text default 'collected', deleted_at timestamptz);
alter table public.catalog_quests enable row level security;
create policy catalog_read on public.catalog_quests for select to anon, authenticated using (deleted_at is null);
grant select on public.catalog_quests to anon, authenticated;
insert into public.catalog_quests(source_id, name, min_level, region, jobs, prerequisites) values
 (1, '헤네시스 모두', 10, '헤네시스', '{}', '{}'),
 (2, '에레브 칸 없음', 10, '에레브', '{}', '{}'),
 (3, '에레브 소울마스터', 30, '에레브', '{1100,1110}', '{}'),
 (4, '리엔 아란', 10, '리엔', '{2000}', '{}'),
 (5, '리엔 칸 없음', 10, '리엔', '{}', '{}'),
 (6, '전사 파이터', 30, '페리온', '{100,110}', '{}'),
 (7, '마법사', 30, '엘리니아', '{200,210}', '{}'),
 (8, '묶음 처음', 20, '헤네시스', '{}', '{}'),
 (9, '묶음 기사단만', 25, '헤네시스', '{1100}', '{8}'),
 (10, '초보자만', 5, '메이플아일랜드', '{0}', '{}'),
 (20015, '어린 여제의 인사', 6, '에레브', '{1000}', '{}');`);
const base = fs.readFileSync("sql/001_schema.sql", "utf8");
await db.exec(base.slice(base.indexOf("create or replace function public.assign_user_id()"), base.indexOf("create or replace function public.handle_new_user()")));
await db.exec("grant execute on function public.assign_user_id() to authenticated");
await db.exec(fs.readFileSync("sql/090_character_catalog_quests.sql", "utf8"));
await db.exec(fs.readFileSync("sql/091_catalog_quest_chains.sql", "utf8"));
const sql = fs.readFileSync("sql/093_quest_jobs_aran.sql", "utf8");
await db.exec(sql);
// 조건 넣기: 1번은 아이템·몬스터, 8번(묶음 처음)은 7개(앞 6개만 나가야 함)
await db.exec(`update catalog_quests set conditions = '[{"i":4000019,"c":100,"n":"달팽이 껍질","v":"gms/83"},{"m":100100,"c":20,"n":"달팽이"}]' where source_id=1;
update catalog_quests set conditions = (select jsonb_agg(jsonb_build_object('i', 4000000+g, 'c', g, 'n', '재료'||g)) from generate_series(1,7) g) where source_id=8;`);
const board = async (args = "") => (await db.query(`select public.catalog_quest_board(${args || "''"}) r`)).rows[0].r;
const before = await board();
const sql103 = fs.readFileSync("sql/103_quest_board_conditions.sql", "utf8");
await db.exec(sql103);
const after = await board();
assert.equal(after.total, before.total, "전체 개수 그대로");
assert.deepEqual(after.regions, before.regions, "지역 개수 그대로");
const strip = r => { const { conditions, ...rest } = r; return rest; };
assert.deepEqual(after.rows.map(strip), before.rows, "조건 말고는 093 결과와 같음");
const q1 = after.rows.find(r => r.source_id === 1);
assert.deepEqual(q1.conditions, [{ i: 4000019, c: 100, n: "달팽이 껍질", v: "gms/83" }, { m: 100100, c: 20, n: "달팽이" }]);
assert.equal(q1.condition_count, 2);
const q8 = after.rows.find(r => r.source_id === 8);
assert.equal(q8.conditions.length, 6, "앞 6개만");
assert.equal(q8.condition_count, 7, "전체 개수는 7");
assert.deepEqual(after.rows.find(r => r.source_id === 2).conditions, [], "조건 없으면 빈 목록");
// 묶음 펼치기
const root = (await db.query("select root from catalog_quest_chain_members where source_id=8")).rows[0]?.root;
assert.ok(root, "8·9 묶음 있음");
const chain = (await db.query("select public.catalog_quest_chain($1) r", [root])).rows[0].r;
const c8 = chain.find(x => x.source_id === 8);
assert.equal(c8.conditions.length, 6); assert.equal(c8.condition_count, 7);
assert.equal(chain.find(x => x.source_id === 9).condition_count, 0);
// 비로그인 읽기
await db.exec("set role anon");
assert.equal((await board()).rows.find(r => r.source_id === 1).conditions.length, 2, "비로그인도 조건을 봄");
await db.exec("reset role");
// 다시 실행
await db.exec(sql103);
assert.deepEqual(await board(), after, "다시 실행해도 같음");
assert.equal((await db.query("select count(*)::int n from catalog_import_private.completed_migrations where name='103_quest_board_conditions'")).rows[0].n, 1);
// 093 전이면 멈춤
const fresh = new PGlite();
await fresh.exec("create schema catalog_import_private; create table catalog_import_private.completed_migrations(name text primary key);");
await assert.rejects(fresh.exec(sql103), /093/);
// 109: 펼친 묶음에도 보상(메소·아이템 앞 4개·개수). 2026-12-10
const items109 = [2000000, 2000001, 2000002, 2000003, 2000004].map((i, k) => ({ i, c: k === 0 ? 5 : 1 }));
await db.query("update public.catalog_quests set reward_meso=1500, reward_items=$1 where source_id=8", [JSON.stringify(items109)]);
const sql109 = fs.readFileSync("sql/109_quest_chain_rewards.sql", "utf8");
await db.exec(sql109); await db.exec(sql109);
const chain109 = (await db.query("select public.catalog_quest_chain($1) r", [root])).rows[0].r;
const r8 = chain109.find(x => x.source_id === 8);
assert.equal(r8.reward_meso, 1500); assert.equal(r8.reward_count, 5); assert.equal(r8.rewards.length, 4, "앞 4개만");
assert.deepEqual(r8.rewards[0], { i: 2000000, c: 5 });
assert.equal(r8.conditions.length, 6, "103 의 조건은 그대로");
assert.deepEqual(chain109.find(x => x.source_id === 9).rewards, []);
await fresh.exec("rollback"); // 앞 103 실패로 멈춘 트랜잭션을 정리한다
await assert.rejects(fresh.exec(sql109), /103/);
console.log("퀘스트 목록 조건(103): 아이템·몬스터 개수·앞 6개·묶음 펼침·093 결과 그대로·비로그인·재실행·093 전 멈춤, 109 묶음 보상 통과");
