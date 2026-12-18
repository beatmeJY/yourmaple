// sql/121: 숙제표 순서를 사용자마다 저장(본인 행만, 숨긴 숙제와 따로 갱신, 다시 실행해도 안전).
import fs from 'node:fs';
import assert from 'node:assert/strict';
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
try {
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;create table characters(id uuid primary key,user_id uuid references auth.users(id));alter table characters enable row level security;create policy own on characters for select to authenticated using(user_id=auth.uid());grant select on characters to authenticated;`);
  const schema = fs.readFileSync('sql/001_schema.sql', 'utf8'), a = schema.indexOf('create or replace function public.assign_user_id()'), b = schema.indexOf('$$;', a) + 3;
  await db.exec(schema.slice(a, b));
  await db.exec(fs.readFileSync('sql/030_homework.sql', 'utf8'));
  await db.exec(fs.readFileSync('sql/031_homework_members.sql', 'utf8'));
  const u1 = '00000000-0000-0000-0000-000000000001', u2 = '00000000-0000-0000-0000-000000000002';
  await db.query('insert into auth.users values($1),($2)', [u1, u2]);
  // 121 전에 숨긴 숙제가 있던 사용자
  await db.query("insert into homework_prefs(user_id, hidden_tasks) values($1, '{dojo}')", [u1]);
  const sql = fs.readFileSync('sql/121_homework_task_order.sql', 'utf8').replace("notify pgrst, 'reload schema';", '');
  await db.exec(sql);
  await db.exec(sql); // 다시 실행
  let row = (await db.query('select hidden_tasks, task_order from homework_prefs where user_id=$1', [u1])).rows[0];
  assert.deepEqual(row.hidden_tasks, ['dojo'], '예전 숨긴 숙제 유지');
  assert.deepEqual(row.task_order, [], '처음엔 빈 순서');

  await db.exec(`set role authenticated;set test.uid='${u1}'`);
  const saveOrder = (order, user = u1) => db.query("insert into homework_prefs(user_id, task_order) values($1, $2) on conflict(user_id) do update set task_order = excluded.task_order", [user, order]);
  await saveOrder(['zakum', 'dojo', 'papulatus']);
  row = (await db.query('select hidden_tasks, task_order from homework_prefs')).rows[0];
  assert.deepEqual(row.task_order, ['zakum', 'dojo', 'papulatus']);
  assert.deepEqual(row.hidden_tasks, ['dojo'], '순서만 저장해도 숨긴 숙제는 그대로');
  await db.query("insert into homework_prefs(user_id, hidden_tasks) values($1, '{}') on conflict(user_id) do update set hidden_tasks = excluded.hidden_tasks", [u1]);
  assert.deepEqual((await db.query('select task_order from homework_prefs')).rows[0].task_order, ['zakum', 'dojo', 'papulatus'], '숨긴 숙제만 바꿔도 순서는 그대로');
  await assert.rejects(() => saveOrder(Array.from({ length: 301 }, (_, i) => `t${i}`)), /task_order_size/);

  // 다른 사용자: 내 순서가 안 보이고, 자기 순서는 따로
  await db.exec(`set test.uid='${u2}'`);
  assert.equal((await db.query('select * from homework_prefs')).rows.length, 0);
  await saveOrder(['dojo'], u2);
  assert.equal((await db.query('select * from homework_prefs')).rows.length, 1);
  await db.exec(`set test.uid='${u1}'`);
  assert.deepEqual((await db.query('select task_order from homework_prefs')).rows.map((r) => r.task_order), [['zakum', 'dojo', 'papulatus']]);

  await db.exec('set role anon');
  await assert.rejects(() => db.query('select * from homework_prefs'), (e) => e.code === '42501');
  console.log('숙제표 순서 SQL121: 재실행·숨긴 숙제와 따로 갱신·크기 제한·본인 행만·비로그인 차단 통과');
} finally {
  await db.close();
}
