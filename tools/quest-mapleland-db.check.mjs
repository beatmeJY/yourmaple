// sql/114 검사(PGlite): "메랜 퀘스트만" — 아란·에반·듀얼블레이드 등 아직 없는 직업 전용 퀘스트를 개수·목록에서 빼고, 끄면 103 과 같은지, SQL 규칙 = JS 규칙인지.
// (아래 준비는 sql/103 검사와 같다): 퀘스트 목록·묶음 펼치기가 완료 조건(앞 6개, 이름·개수·번호)을 함께 돌려주는지, 093 결과(개수·거르기)는 그대로인지, 다시 실행해도 같은지.
process.on("uncaughtException", (error) => { console.error(error.stack); process.exit(1); });
import fs from "node:fs";
import assert from "node:assert/strict";
import { questInMapleland } from "../js/quest-job-filter.js";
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
await db.exec(`insert into public.catalog_quests(source_id, name, min_level, region, jobs) values
 (21600, '푸니의 부탁', 10, '리엔', '{2000,2100,2110}'),
 (22400, '드래곤 라이딩에 대한 소문', 20, '엘리니아', '{2001,2200,2210}'),
 (2350, '듀얼블레이드 전용', 20, '커닝시티', '{430,431}'),
 (23015, '재규어 길들이기', 20, '에델슈타인', '{3300,3310}'),
 (3001, '배틀메이지', 20, '에델슈타인', '{3200,3210}'),
 (2010, '여러 직업', 15, '리스항구', '{100,430,2100,2200}'),
 (3539, '캐논슈터만', 15, '리스항구', '{501,530}')`);
const before114 = await board();
const sql114 = fs.readFileSync("sql/114_quest_board_mapleland.sql", "utf8");
await db.exec(sql114);
const off = await board();
assert.deepEqual(off, before114, "끄면(기본) 103 과 같음");
const on = await board("p_mapleland => true");
const ids = on.rows.map(r => r.source_id);
for (const hidden of [4, 5, 21600, 22400, 2350, 23015, 3539]) assert.ok(!ids.includes(hidden), hidden + " 빠짐");
for (const kept of [1, 2, 3, 6, 7, 10, 3001, 2010, 20015]) assert.ok(ids.includes(kept) || on.rows.some(r => r.chain_root && kept === 8), kept + " 남음");
assert.equal(on.total, off.total - 7, "7개 빠짐");
assert.equal(on.regions["리엔"], undefined, "리엔 개수도 빠짐");
// SQL 규칙 = JS 규칙(모든 행)
const all = (await db.query("select source_id, jobs, region, public.catalog_quest_in_mapleland(jobs, region) ok from public.catalog_quests")).rows;
for (const r of all) assert.equal(r.ok, questInMapleland(r), "규칙 같음 " + r.source_id);
const cases = [[[], "헤네시스", true], [[], "리엔", false], [[0], "", true], [[434], "", false], [[422], "", true], [[501], "", false], [[520], "", true], [[1512], "", true], [[2112], "", false], [[3000], "", true], [[3212], "", true], [[3512], "", false]];
for (const [jobs, region, want] of cases) {
  const got = (await db.query("select public.catalog_quest_in_mapleland($1::int[], $2) ok", [jobs, region])).rows[0].ok;
  assert.equal(got, want, JSON.stringify(jobs)); assert.equal(questInMapleland({ jobs, region }), want, "JS " + JSON.stringify(jobs));
}
// 직업 거르기와 함께, 비로그인, 재실행, 7개 함수는 없음
await db.exec("set role anon");
assert.equal((await board("p_mapleland => true")).total, on.total, "비로그인도 같음");
await db.exec("reset role");
await db.exec(sql114);
assert.deepEqual(await board("p_mapleland => true"), on, "다시 실행해도 같음");
assert.equal((await db.query("select count(*)::int n from pg_proc where proname='catalog_quest_board'")).rows[0].n, 1, "함수 하나만");
const fresh = new PGlite();
await fresh.exec("create schema catalog_import_private; create table catalog_import_private.completed_migrations(name text primary key);");
await assert.rejects(fresh.exec(sql114), /103/);
console.log("퀘스트 메랜만(114): 끄면 103 과 같음·아란/에반/듀블/와헌/캐논 빠짐·개수·SQL=JS·비로그인·재실행·103 전 멈춤 통과");
