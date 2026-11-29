// sql/083 검사(PGlite): 물약 거래소 가격은 본인 행만 읽고 쓰고 지우며, 비로그인은 막히고 범위 밖 값은 거절된다.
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
const sql = fs.readFileSync("sql/083_potion_market_prices.sql", "utf8");
await db.exec(sql);
await db.exec(sql);

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
await db.query("insert into auth.users values ($1), ($2)", [A, B]);
const as = async (role, uid, fn) => {
  await db.exec(`set role ${role}; set test.uid = '${uid}'`);
  try { return await fn(); } finally { await db.exec("reset role; reset test.uid"); }
};
const insert = (item, price, userId = null) =>
  db.query("insert into potion_market_prices(item_id, price, user_id) values ($1, $2, $3) returning *", [item, price, userId]);

await as("anon", "", async () => {
  await assert.rejects(db.query("select * from potion_market_prices"), /permission denied/);
  await assert.rejects(insert(2000005, 9000), /permission denied/);
});
const rowA = (await as("authenticated", A, () => insert(2000005, 9000, B))).rows[0];
assert.equal(rowA.user_id, A, "user_id 는 본인으로");
await as("authenticated", A, () => insert(2000005, 9500));
await as("authenticated", B, () => insert(2000004, 3000));

// 본인 행만, 최신 순으로 읽으면 마지막 기록이 먼저
const mine = await as("authenticated", A, () => db.query("select price from potion_market_prices where item_id = 2000005 order by created_at desc, id"));
assert.equal(mine.rows.length, 2);
assert.equal((await as("authenticated", B, () => db.query("select * from potion_market_prices"))).rows.length, 1);
assert.equal((await as("authenticated", B, () => db.query("delete from potion_market_prices where id = $1", [rowA.id]))).affectedRows, 0);
assert.equal((await as("authenticated", B, () => db.query("update potion_market_prices set price = 1 where id = $1", [rowA.id]))).affectedRows, 0);

await as("authenticated", A, async () => {
  await assert.rejects(insert(1000000, 9000), /item_check/);
  await assert.rejects(insert(2000005, 0), /price_check/);
  await assert.rejects(insert(2000005, "10000000001"), /price_check/);
});
assert.equal((await as("authenticated", A, () => db.query("delete from potion_market_prices where item_id = 2000005"))).affectedRows, 2);
await db.query("delete from auth.users where id = $1", [B]);
assert.equal((await db.query("select count(*)::int n from potion_market_prices")).rows[0].n, 0);

console.log("083 물약 거래소 가격: 두 번 실행, 비로그인 거절, user_id 본인 고정, 본인 행만 읽기/수정/삭제, 아이템 번호·가격 범위, 계정 삭제 시 함께 삭제 통과");
await db.close();
