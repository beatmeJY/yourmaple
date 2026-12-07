// sql/093 검사(PGlite): 아란 직업 추가, 캐릭터 직업으로 깰 수 있는 퀘스트 세기(에레브는 시그너스·리엔은 아란, 직업 칸이 있으면 칸 우선),
// 목록 함수의 "내 직업만" 거르기·지역별 전체/직업 개수·직업 전체 개수, 묶음 펼치기의 ok, 어린 여제의 인사 레벨, 다시 실행해도 안전한지.
// 화면 가짜 DB 규칙(js/quest-job-filter.js)이 SQL 과 같은지도 본다.
process.on("uncaughtException", (error) => { console.error(error.stack); process.exit(1); });
import fs from "node:fs";
import assert from "node:assert/strict";
import { QUEST_JOB_IDS, questForJob, questJobIds } from "../js/quest-job-filter.js";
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
const history = async () => (await db.query("select count(*)::int n from catalog_changes")).rows[0].n;
const h1 = await history();
await db.exec(sql); // 다시 실행해도 안전
assert.equal(await history(), h1, "다시 실행해도 이력이 늘지 않음");

// 아란 직업
assert.deepEqual((await db.query("select id, family, rank, name from jobs where id='aran'")).rows, [{ id: "aran", family: "전사", rank: null, name: "아란" }]);

// 화면 규칙과 SQL 규칙이 같다
for (const id of QUEST_JOB_IDS) {
  const ids = (await db.query("select public.catalog_quest_job_ids($1) r", [id])).rows[0].r;
  assert.deepEqual(ids, questJobIds(id), `직업 번호 ${id}`);
}
assert.equal((await db.query("select public.catalog_quest_job_ids('모르는 직업') r")).rows[0].r, null);
assert.deepEqual(questJobIds("hero"), [0, 100, 110, 111, 112]);
assert.deepEqual(questJobIds("swordsman"), [0, 100, 110, 111, 112, 120, 121, 122, 130, 131, 132], "1차는 갈래 전부");
assert.deepEqual(questJobIds("aran"), [2000, 2100, 2110, 2111, 2112]);
const quests = (await db.query("select source_id, region, jobs from catalog_quests order by source_id")).rows;
for (const id of [...QUEST_JOB_IDS, "unknown"]) {
  const got = (await db.query("select source_id, public.catalog_quest_for_job(t, public.catalog_quest_job_ids($1)) ok from catalog_quests t order by source_id", [id])).rows;
  assert.deepEqual(got.map(r => r.ok), quests.map(q => questForJob(q, questJobIds(id))), `퀘스트 가리기 ${id}`);
}

// 캐릭터: A 의 히어로·소울마스터·아란·직업 미정, B 의 아란
const A = "00000000-0000-4000-8000-00000000000a", B = "00000000-0000-4000-8000-00000000000b";
const HERO = "10000000-0000-4000-8000-000000000001", SOUL = "10000000-0000-4000-8000-000000000002", ARAN = "10000000-0000-4000-8000-000000000003",
  NONE = "10000000-0000-4000-8000-000000000004", OTHER = "10000000-0000-4000-8000-000000000005";
await db.query("insert into auth.users values ($1), ($2)", [A, B]);
await db.query("insert into characters values ($1,$6,'히어로','hero'), ($2,$6,'소마','soul-master'), ($3,$6,'아란','aran'), ($4,$6,'미정',null), ($5,$7,'남','aran')", [HERO, SOUL, ARAN, NONE, OTHER, A, B]);
const as = async (role, uid, fn) => {
  await db.exec(`set role ${role}; set test.uid = '${uid}'`);
  try { return await fn(); } finally { await db.exec("reset role; reset test.uid"); }
};
const board = (args = {}) => db.query("select public.catalog_quest_board($1,$2,$3,$4,$5,$6,$7) r",
  [args.q ?? "", args.regions ?? null, args.level ?? null, 0, args.character ?? null, args.status ?? "all", args.mine ?? true]).then(r => r.rows[0].r);
const ids = r => r.rows.map(x => x.source_id).sort((a, b) => a - b);

await as("authenticated", A, async () => {
  await db.query("insert into character_catalog_quests(character_id, quest_source_id) values ($1, 1), ($1, 2), ($1, 7)", [SOUL]);
  // 히어로: 에레브·리엔·마법사·기사단·초보자 전용은 빼고 초보자(0)도 포함
  let r = await board({ character: HERO });
  assert.deepEqual(ids(r), [1, 6, 8, 10], "히어로가 깰 수 있는 것만(묶음 8-9 는 8만)");
  assert.equal(r.job_known, true);
  assert.equal(r.job_total, 4);
  assert.equal(r.rows.find(x => x.source_id === 8).chain_size, 1, "묶음 개수도 그 직업 것만");
  assert.equal(r.regions["에레브"], 3, "지역 탭 개수는 전체");
  assert.equal(r.job_regions["에레브"], undefined, "직업 기준 에레브는 없음");
  assert.equal(r.job_regions["헤네시스"], 2);
  // 소울마스터: 에레브 3개(칸 없음·소울마스터·노블레스) + 헤네시스 + 묶음 둘 다, 리엔·전사·마법사·초보자 빼기
  r = await board({ character: SOUL });
  assert.deepEqual(ids(r), [1, 2, 3, 8, 20015]);
  assert.equal(r.rows.find(x => x.source_id === 8).chain_size, 2);
  assert.deepEqual([r.job_total, r.job_done], [6, 2], "마법사 퀘스트(7) 체크는 직업 개수에 안 들어감");
  assert.equal(r.done_regions["엘리니아"], 1, "지역 탭 깬 개수는 전체 기준");
  assert.deepEqual([r.job_regions["에레브"], r.job_done_regions["에레브"]], [3, 1]);
  // 검색어를 넣어도 직업 전체 개수는 그대로, 지역 개수는 검색 기준
  const s = await board({ character: SOUL, q: "칸 없음" });
  assert.equal(s.job_total, 6);
  assert.deepEqual([s.regions["에레브"], s.regions["리엔"], s.job_regions["에레브"], s.job_regions["리엔"]], [1, 1, 1, undefined]);
  // 아란: 리엔 둘
  r = await board({ character: ARAN });
  assert.deepEqual(ids(r), [1, 4, 5, 8]);
  // 내 직업만 끄면 모두 보이고 ok 로 표시
  r = await board({ character: HERO, mine: false });
  assert.equal(r.rows.length, 10);
  assert.equal(r.rows.find(x => x.source_id === 2).ok, false);
  assert.equal(r.rows.find(x => x.source_id === 8).ok, true, "묶음 안에 하나라도 되면 ok");
  assert.equal(r.rows.find(x => x.source_id === 8).chain_size, 2);
  // 직업 미정·남의 캐릭터는 거르지 않음
  for (const character of [NONE, OTHER]) {
    r = await board({ character });
    assert.equal(r.rows.length, 10);
    assert.deepEqual([r.job_known, r.job_total ?? null, r.job_regions ?? null], [false, null, null]);
  }
  // 상태 거르기는 거른 퀘스트 기준
  assert.deepEqual(ids(await board({ character: SOUL, status: "done" })), [1, 2]);
  // 묶음 펼치기 ok
  const chain = (await db.query("select public.catalog_quest_chain(8, $1) r", [HERO])).rows[0].r;
  assert.deepEqual(chain.map(x => [x.source_id, x.ok]), [[8, true], [9, false]]);
  // 예전 6개 인자 호출도 그대로 된다(기본값 p_my_job=true)
  const old = (await db.query("select public.catalog_quest_board('', null, null, 0, $1, 'all') r", [HERO])).rows[0].r;
  assert.equal(old.rows.length, 4);
});
// 비로그인: 거르지 않음
await as("anon", "", async () => {
  const r = await board({ character: HERO });
  assert.equal(r.rows.length, 10);
  assert.equal(r.job_known, false);
});

// 어린 여제의 인사 레벨 1, 이력 1건
assert.equal((await db.query("select min_level from catalog_quests where source_id=20015")).rows[0].min_level, 1);
assert.equal(h1, 1);
assert.equal((await db.query("select count(*)::int n from catalog_import_private.change_backups")).rows[0].n, 1);
assert.equal((await db.query("select revision::int r from catalog_revision")).rows[0].r, 8);
assert.ok((await db.query("select 1 from catalog_import_private.completed_migrations where name='093_quest_jobs_aran'")).rows.length);
console.log("quest-jobs-db check 통과");
