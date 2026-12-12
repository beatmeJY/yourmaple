// sql/116 검사(PGlite): 돈 되는 퀘스트는 본인 행만 읽고 쓰고 지우며, 비로그인은 막히고 범위 밖 값·같은 퀘스트 두 번은 거절된다.
process.on("uncaughtException", (error) => { console.error(error.stack); process.exit(1); });
import fs from "node:fs";
import assert from "node:assert/strict";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;`);
const base = fs.readFileSync("sql/001_schema.sql", "utf8");
await db.exec(base.slice(base.indexOf("create or replace function public.assign_user_id()"), base.indexOf("create or replace function public.handle_new_user()")));
await db.exec("grant execute on function public.assign_user_id() to authenticated");
const sql = fs.readFileSync("sql/116_money_quests.sql", "utf8");
await db.exec(sql);

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
await db.query("insert into auth.users values ($1), ($2)", [A, B]);
const as = async (role, uid, fn) => {
  await db.exec(`set role ${role}; set test.uid = '${uid}'`);
  try { return await fn(); } finally { await db.exec("reset role; reset test.uid"); }
};
const add = (sid, profit = null, minutes = null, userId = null) =>
  db.query("insert into money_quests(quest_source_id, profit, minutes, user_id) values ($1, $2, $3, $4) returning *", [sid, profit, minutes, userId]);

await as("anon", "", async () => {
  await assert.rejects(db.query("select * from money_quests"), /permission denied/);
  await assert.rejects(add(2024), /permission denied/);
});

const rowA = (await as("authenticated", A, () => add(2024, 500000, 12.5, B))).rows[0];
assert.equal(rowA.user_id, A);
await as("authenticated", A, () => add(3064));
await as("authenticated", B, () => add(2024, 1));
assert.equal((await as("authenticated", A, () => db.query("select * from money_quests"))).rows.length, 2);
assert.equal((await as("authenticated", B, () => db.query("select * from money_quests"))).rows.length, 1);

// 같은 퀘스트는 한 번만(다른 사람은 따로)
await as("authenticated", A, () => assert.rejects(add(2024), /money_quests_user_quest_idx/));

// 남의 행은 못 고치고 못 지운다
assert.equal((await as("authenticated", B, () => db.query("update money_quests set profit = 1 where id = $1", [rowA.id]))).affectedRows, 0);
assert.equal((await as("authenticated", B, () => db.query("delete from money_quests where id = $1", [rowA.id]))).affectedRows, 0);

// 범위: 음수·너무 큰 수익, 0분·하루 넘는 시간, 퀘스트 번호 0 거절. 비우기(null)는 됨
await as("authenticated", A, async () => {
  await assert.rejects(add(1, -1), /values_check/);
  await assert.rejects(add(1, "1000000000000"), /values_check/);
  await assert.rejects(add(1, 1, 0), /values_check/);
  await assert.rejects(add(1, 1, 1441), /values_check/);
  await assert.rejects(add(0), /values_check/);
  await db.query("update money_quests set profit = null, minutes = null where id = $1", [rowA.id]);
});

// 다시 실행해도 적어 둔 값은 그대로
await db.exec(sql);
assert.equal((await db.query("select count(*)::int n from money_quests")).rows[0].n, 3);

await db.query("delete from auth.users where id = $1", [B]);
assert.equal((await db.query("select count(*)::int n from money_quests where user_id = $1", [B])).rows[0].n, 0);
console.log("116 돈 되는 퀘스트: 비로그인 거절, user_id 본인 고정, 본인 행만, 같은 퀘스트 한 번, 범위 검사, 재실행 값 유지, 계정 삭제 시 함께 삭제 통과");
await db.close();
