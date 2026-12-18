// sql/122: 사냥 기록에 맵 번호(map_id). 예전 기록 그대로, 범위 검사, 맵 풀기, 다시 실행해도 안전, 본인 행 정책은 그대로.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const quiet = (sql) => sql.replace("notify pgrst, 'reload schema';", '');
try {
  // 008 의 hunts 와 같은 핵심 칸·본인 행 정책만 만든다(다른 표 의존을 피하려고).
  await db.exec(`create role authenticated;create function uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
    create table public.hunts(id uuid primary key default gen_random_uuid(), user_id uuid not null default uid(), character_name text not null, title text);
    alter table public.hunts enable row level security;
    create policy own on public.hunts for all to authenticated using(user_id=uid()) with check(user_id=uid());
    grant select, insert, update, delete on public.hunts to authenticated;`);
  const u1 = '00000000-0000-0000-0000-000000000001', u2 = '00000000-0000-0000-0000-000000000002';
  await db.exec(`set role authenticated;set test.uid='${u1}'`);
  const old = (await db.query("insert into hunts(character_name, title) values('단풍', '파풀라투스') returning id")).rows[0].id;
  await db.exec('reset role');
  const sql = quiet(fs.readFileSync('sql/122_hunt_map.sql', 'utf8'));
  await db.exec(sql);
  await db.exec(sql); // 다시 실행
  await db.exec(`set role authenticated;set test.uid='${u1}'`);
  assert.equal((await db.query('select map_id from hunts where id=$1', [old])).rows[0].map_id, null, '예전 기록은 맵 없음');
  const add = (mapId) => db.query("insert into hunts(character_name, title, map_id) values('단풍', '망각의 길2', $1) returning id", [mapId]);
  const withMap = (await add(270020200)).rows[0].id;
  assert.equal((await db.query('select map_id from hunts where id=$1', [withMap])).rows[0].map_id, 270020200);
  await assert.rejects(() => add(-1), /hunts_map_id_check/);
  await db.query('update hunts set map_id = null where id=$1', [withMap]);
  assert.equal((await db.query('select map_id from hunts where id=$1', [withMap])).rows[0].map_id, null, '맵 풀기');
  await db.exec(`set test.uid='${u2}'`);
  assert.equal((await db.query('select * from hunts')).rows.length, 0, '남의 기록은 안 보임');
  console.log('hunt-map-db check ok');
} finally { await db.close(); }
