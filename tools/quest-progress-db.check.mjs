// sql/090·091 검사(PGlite): 캐릭터별 퀘스트 완료 체크는 본인 행·본인 캐릭터만 읽고 쓰고 지우며, 목록 함수는 여러 지역 거르기·고른 지역 순서·
// 완료 여부/개수·완료 거르기를 돌려준다. 비로그인도 목록은 보이고(모두 안 깬 것), 남의 캐릭터 체크는 보이지 않는다. 다시 실행해도 안전한지 본다.
process.on("uncaughtException", (error) => { console.error(error.stack); process.exit(1); });
import fs from "node:fs";
import assert from "node:assert/strict";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
// Supabase 흉내: auth.users·auth.uid()(시험용 설정값), 캐릭터 표, 공용 퀘스트 표(077·079에서 목록 함수가 쓰는 칸만)
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
create schema catalog_import_private; create table catalog_import_private.completed_migrations(name text primary key);
create table public.characters(id uuid primary key, user_id uuid not null references auth.users(id), name text);
alter table public.characters enable row level security;
create policy own on public.characters for select to authenticated using (user_id = auth.uid());
grant select on public.characters to authenticated;
create table public.catalog_revision(singleton boolean primary key, revision bigint); insert into public.catalog_revision values(true, 7);
grant select on public.catalog_revision to anon, authenticated;
create table public.catalog_quests(id uuid primary key default gen_random_uuid(), source_id integer unique not null, name text not null, min_level integer, max_level integer,
  jobs integer[] not null default '{}', reward_exp bigint, reward_meso bigint, region text, start_npc jsonb, end_npc jsonb, conditions jsonb not null default '[]',
  reward_items jsonb not null default '[]', prerequisites integer[] not null default '{}', next_quests integer[] not null default '{}', deleted_at timestamptz);
alter table public.catalog_quests enable row level security;
create policy catalog_read on public.catalog_quests for select to anon, authenticated using (deleted_at is null);
grant select on public.catalog_quests to anon, authenticated;
insert into public.catalog_quests(source_id, name, min_level, max_level, region) values
 (1, '헤네시스 하나', 10, null, '헤네시스'), (2, '헤네시스 둘', 30, null, '헤네시스'), (3, '엘리니아 하나', 5, null, '엘리니아'),
 (4, '오르비스 하나', 35, null, '오르비스'), (5, '지역 없음', null, null, null), (6, '지운 퀘스트', 1, null, '헤네시스');
update public.catalog_quests set deleted_at = now() where source_id = 6;`);
const base = fs.readFileSync("sql/001_schema.sql", "utf8");
await db.exec(base.slice(base.indexOf("create or replace function public.assign_user_id()"), base.indexOf("create or replace function public.handle_new_user()")));
await db.exec("grant execute on function public.assign_user_id() to authenticated");
const sql = fs.readFileSync("sql/090_character_catalog_quests.sql", "utf8");
await db.exec(sql);
await db.exec(sql); // 다시 실행해도 안전

const A = "00000000-0000-4000-8000-00000000000a", B = "00000000-0000-4000-8000-00000000000b";
const CA = "10000000-0000-4000-8000-00000000000a", CA2 = "10000000-0000-4000-8000-0000000000a2", CB = "10000000-0000-4000-8000-00000000000b";
await db.query("insert into auth.users values ($1), ($2)", [A, B]);
await db.query("insert into characters values ($1,$2,'가'), ($3,$2,'나'), ($4,$5,'다')", [CA, A, CA2, CB, B]);
const as = async (role, uid, fn) => {
  await db.exec(`set role ${role}; set test.uid = '${uid}'`);
  try { return await fn(); } finally { await db.exec("reset role; reset test.uid"); }
};
const check = (character, quest, userId = null) => db.query("insert into character_catalog_quests(character_id, quest_source_id, user_id) values ($1,$2,$3) returning *", [character, quest, userId]);
const board = (args = {}) => db.query("select public.catalog_quest_board($1,$2,$3,$4,$5,$6) r",
  [args.q ?? "", args.regions ?? null, args.level ?? null, args.page ?? 0, args.character ?? null, args.status ?? "all"]).then(r => r.rows[0].r);

// 비로그인: 체크 쓰기 막힘, 읽으면 0행, 목록은 보임
await as("anon", "", async () => {
  await assert.rejects(check(CA, 1), /permission denied/);
  assert.equal((await db.query("select * from character_catalog_quests")).rows.length, 0);
  const r = await board();
  assert.equal(r.total, 5, "지운 퀘스트는 빠짐");
  assert.ok(r.rows.every(x => x.done === false));
  assert.deepEqual(r.done_regions, {});
});

// 본인 캐릭터만 체크, user_id 는 트리거가 본인으로
const row = (await as("authenticated", A, () => check(CA, 1, B))).rows[0];
assert.equal(row.user_id, A);
await as("authenticated", A, () => check(CA, 3));
await as("authenticated", A, () => check(CA2, 2));
await as("authenticated", A, async () => {
  await assert.rejects(check(CB, 1), /본인 캐릭터/, "남의 캐릭터에 체크 불가");
  await assert.rejects(check(CA, 1), /duplicate|unique/, "같은 퀘스트 두 번 불가");
  await assert.rejects(check(CA, 0), /check/, "퀘스트 번호는 1 이상");
});
await as("authenticated", B, () => check(CB, 4));

// 목록: 고른 캐릭터의 완료 여부·지역별 개수
await as("authenticated", A, async () => {
  let r = await board({ character: CA });
  assert.equal(r.total, 5);
  assert.deepEqual(r.regions, { "": 1, "헤네시스": 2, "엘리니아": 1, "오르비스": 1 });
  assert.deepEqual(r.done_regions, { "헤네시스": 1, "엘리니아": 1 });
  assert.deepEqual(r.rows.filter(x => x.done).map(x => x.source_id).sort(), [1, 3]);
  assert.equal(r.revision, 7);
  // 다른 캐릭터는 따로
  r = await board({ character: CA2 });
  assert.deepEqual(r.rows.filter(x => x.done).map(x => x.source_id), [2]);
  // 남의 캐릭터 번호를 넣어도 남의 체크는 안 보임
  r = await board({ character: CB });
  assert.ok(r.rows.every(x => !x.done), "남의 체크는 RLS로 숨김");
  // 여러 지역: 고른 지역 순서 → 레벨 순
  r = await board({ character: CA, regions: ["엘리니아", "헤네시스"] });
  assert.deepEqual(r.rows.map(x => x.source_id), [3, 1, 2]);
  assert.equal(r.total, 3);
  assert.deepEqual(r.regions, { "": 1, "헤네시스": 2, "엘리니아": 1, "오르비스": 1 }, "지역 개수는 지역 거르기와 상관없이");
  r = await board({ regions: [""] });
  assert.deepEqual(r.rows.map(x => x.source_id), [5], "'' 는 지역 없음");
  // 완료 거르기
  assert.deepEqual((await board({ character: CA, status: "done" })).rows.map(x => x.source_id), [3, 1]);
  assert.deepEqual((await board({ character: CA, status: "todo", regions: ["헤네시스"] })).rows.map(x => x.source_id), [2]);
  assert.equal((await board({ status: "done" })).total, 0, "캐릭터 없이 깬 것만 보면 없음");
  assert.equal((await board({ status: "이상한 값" })).total, 5, "모르는 값은 전체");
  // 검색어·레벨은 077과 같은 규칙
  assert.equal((await board({ q: "오르 비스" })).total, 1);
  assert.deepEqual((await board({ level: 8 })).rows.map(x => x.source_id), [3, 5]);
  // 지우기(안 깬 것으로)
  await db.query("delete from character_catalog_quests where character_id=$1 and quest_source_id=1", [CA]);
  assert.deepEqual((await board({ character: CA, status: "done" })).rows.map(x => x.source_id), [3]);
  // 남의 행은 지워지지 않음
  assert.equal((await db.query("delete from character_catalog_quests where character_id=$1 returning *", [CB])).rows.length, 0);
});
assert.equal((await db.query("select count(*)::int n from character_catalog_quests where character_id=$1", [CB])).rows[0].n, 1);

// 지운 공용 퀘스트에 남은 체크는 목록에 안 나오고, 다시 실행해도 체크는 그대로
await as("authenticated", A, () => check(CA, 6));
await db.exec(sql);
assert.equal((await db.query("select count(*)::int n from character_catalog_quests")).rows[0].n, 4);
await as("authenticated", A, async () => assert.ok(!(await board({ character: CA })).rows.some(x => x.source_id === 6)));
// 캐릭터를 지우면 체크도 지워짐
await db.query("delete from characters where id=$1", [CA2]);
assert.equal((await db.query("select count(*)::int n from character_catalog_quests where character_id=$1", [CA2])).rows[0].n, 0);

// ---- sql/091: 연속 퀘스트 묶기 ----
// 이음: 10→11→12(11은 엘리니아), 12 의 다음 13·14 갈래, 20↔21(서로 선행/다음으로 같은 이음), 30은 지운 퀘스트 31을 선행으로(묶음 아님)
await db.exec(`insert into catalog_quests(source_id, name, min_level, region, prerequisites, next_quests) values
 (10, '묶음 첫째', 20, '헤네시스', '{}', '{11}'), (11, '묶음 둘째', 25, '엘리니아', '{10}', '{12}'), (12, '묶음 셋째', 30, '헤네시스', '{11}', '{13,14}'),
 (13, '갈래 하나', 35, '헤네시스', '{12}', '{}'), (14, '갈래 둘', 35, '오르비스', '{12}', '{}'),
 (20, '짝 하나', 40, '오르비스', '{}', '{21}'), (21, '짝 둘', 41, '오르비스', '{20}', '{}'),
 (31, '지운 선행', 1, '헤네시스', '{}', '{30}'), (30, '외톨이', 50, '헤네시스', '{31}', '{}');
update catalog_quests set deleted_at = now() where source_id = 31;`);
const sql091 = fs.readFileSync("sql/091_catalog_quest_chains.sql", "utf8");
await db.exec(sql091);
await db.exec(sql091); // 다시 실행해도 안전
const members = async () => (await db.query("select source_id, root, first_id, step, size from catalog_quest_chain_members order by source_id")).rows.map(r => [r.source_id, r.root, r.first_id, r.step, r.size]);
assert.deepEqual(await members(), [[10, 10, 10, 0, 5], [11, 10, 10, 1, 5], [12, 10, 10, 2, 5], [13, 10, 10, 3, 5], [14, 10, 10, 3, 5], [20, 20, 20, 0, 2], [21, 20, 20, 1, 2]], "지운 퀘스트는 이음에서 빠짐");
await as("authenticated", A, async () => {
  await check(CA, 10); await check(CA, 11);
  let r = await board({ character: CA });
  const chain = r.rows.find(x => x.chain_root === 10);
  assert.ok(chain, "묶음은 한 장");
  assert.equal(r.rows.filter(x => [10, 11, 12, 13, 14].includes(x.source_id)).length, 1);
  assert.deepEqual([chain.source_id, chain.region, chain.chain_size, chain.chain_done, chain.done, chain.next.source_id, chain.chain_levels], [10, "헤네시스", 5, 2, false, 12, [20, 35]]);
  assert.equal(r.total, 5 + 2 + 1, "단독 5개(1~5) + 묶음 2장 + 외톨이(선행이 지워짐)");
  assert.equal(r.regions["헤네시스"], 2 + 5 + 1, "지역 개수는 퀘스트 수, 묶음은 첫 퀘스트 지역으로");
  assert.equal(r.regions["엘리니아"], 1, "엘리니아 단독 1개(묶음 둘째는 헤네시스로 셈)");
  assert.equal(r.done_regions["헤네시스"], 2);
  // 지역: 첫 퀘스트 지역에만
  assert.ok(!(await board({ regions: ["엘리니아"] })).rows.some(x => x.chain_root === 10));
  assert.ok((await board({ regions: ["오르비스"] })).rows.some(x => x.chain_root === 20));
  // 안 깬 것이 하나라도 있으면 안 깬
  assert.ok((await board({ character: CA, status: "todo" })).rows.some(x => x.chain_root === 10));
  assert.ok(!(await board({ character: CA, status: "done" })).rows.some(x => x.chain_root === 10));
  for (const n of [12, 13, 14]) await check(CA, n);
  r = await board({ character: CA, status: "done" });
  assert.ok(r.rows.find(x => x.chain_root === 10)?.done, "모두 깨면 깬");
  assert.equal(r.rows.find(x => x.chain_root === 10).next, null);
  // 검색어: 묶음 안 하나만 맞아도 묶음이 나오고, 지역 개수는 맞는 퀘스트만
  r = await board({ q: "갈래 둘" });
  assert.deepEqual(r.rows.map(x => x.chain_root), [10]);
  assert.equal(r.rows[0].chain_hits, 1);
  assert.deepEqual(r.regions, { "헤네시스": 1 });
  // 펼치기: 단계 순서·완료·맞는 것
  const chain2 = (await db.query("select public.catalog_quest_chain(10, $1, '갈래', null) r", [CA])).rows[0].r;
  assert.deepEqual(chain2.map(x => [x.source_id, x.step, x.done, x.hit, x.first]), [[10, 0, true, false, true], [11, 1, true, false, false], [12, 2, true, false, false], [13, 3, true, true, false], [14, 3, true, true, false]]);
  assert.deepEqual((await db.query("select public.catalog_quest_chain(10, $1) r", [CB])).rows[0].r.map(x => x.done), [false, false, false, false, false], "남의 체크는 안 보임");
});
// 비로그인도 펼치기 가능
await as("anon", "", async () => assert.equal((await db.query("select jsonb_array_length(public.catalog_quest_chain(20)) n")).rows[0].n, 2));
// 표가 바뀌면 트리거가 다시 만든다: 이음 끊기·지우기·되살리기
await db.exec("update catalog_quests set next_quests='{}' where source_id=20; update catalog_quests set prerequisites='{}' where source_id=21");
assert.ok(!(await members()).some(m => m[0] === 20), "이음이 없어지면 묶음에서 빠짐");
await db.exec("update catalog_quests set deleted_at=now() where source_id=11");
assert.deepEqual((await members()).filter(m => [10, 11, 12, 13, 14].includes(m[0])).map(m => [m[0], m[1], m[2], m[3]]), [[12, 12, 12, 0], [13, 12, 12, 1], [14, 12, 12, 1]], "가운데를 지우면 나뉨(10은 외톨이, 12가 새 첫 퀘스트)");
await db.exec("update catalog_quests set deleted_at=null where source_id=11");
assert.deepEqual((await members()).map(m => m[0]), [10, 11, 12, 13, 14]);
// 돌고 도는 이음도 멈춘다
await db.exec("insert into catalog_quests(source_id, name, prerequisites, next_quests) values (40,'돌기1','{41}','{41}'),(41,'돌기2','{40}','{40}')");
assert.equal((await members()).filter(m => m[1] === 40).length, 2);

// 로컬 실제 등록 자료(있을 때만): 묶음 수·첫 퀘스트
const real = "data/local/quest-collect/quests.sql";
if (fs.existsSync(real)) {
  const db2 = new PGlite();
  await db2.exec(`create role anon; create role authenticated; create schema catalog_import_private; create table catalog_import_private.completed_migrations(name text primary key);
  create schema auth; create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
  create table public.characters(id uuid primary key); create table public.character_catalog_quests(character_id uuid, quest_source_id integer);
  create table public.catalog_revision(singleton boolean primary key, revision bigint); insert into public.catalog_revision values(true,1);
  create table public.catalog_quests(id uuid primary key default gen_random_uuid(),source_id integer unique,name text,min_level int,max_level int,jobs int[] default '{}',reward_exp bigint,reward_meso bigint,reward_fame int,start_npc jsonb,end_npc jsonb,start_map int,end_map int,region text,region_group text,start_text text,progress_text text,complete_text text,conditions jsonb default '[]',reward_method text,reward_items jsonb default '[]',prerequisites int[] default '{}',next_quests int[] default '{}',source text default 'collected',deleted_at timestamptz);`);
  await db2.exec(sql091);
  for (const part of fs.readFileSync(real, "utf8").match(/insert into public\.catalog_quests[\s\S]*?(?=\non conflict)/g)) await db2.exec(part + ";");
  const s2 = (await db2.query("select count(distinct root)::int chains, count(*)::int quests, max(size)::int biggest from catalog_quest_chain_members")).rows[0];
  const b2 = (await db2.query("select public.catalog_quest_board('', null, null, 0, null, 'all') r")).rows[0].r;
  const total = (await db2.query("select count(*)::int n from catalog_quests")).rows[0].n;
  assert.equal(b2.total, total - s2.quests + s2.chains, "카드 수 = 단독 + 묶음");
  assert.equal(Object.values(b2.regions).reduce((a, b) => a + Number(b), 0), total, "지역 개수 합 = 퀘스트 수");
  console.log(`  실제 자료: 퀘스트 ${total}개 → 묶음 ${s2.chains}개(${s2.quests}개, 가장 큰 것 ${s2.biggest}개), 카드 ${b2.total}장`);
}
console.log("quest-progress-db check 통과");
