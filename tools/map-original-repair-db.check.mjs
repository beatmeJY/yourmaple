// sql/106 검사(PGlite): SQL 안의 이전 값으로 맵을 만들고 실행하면 모든 맵이 새 값이 되고(이력 1건씩),
// 다시 실행해도 같으며, 한 맵이라도 예상과 다르면 전체가 멈추는지 본다. 사헬지대 2는 105 실행 전·후 어느 쪽에서도 된다.
process.on("uncaughtException", error => { console.error(error.stack); process.exit(1); });
import fs from "node:fs";
import assert from "node:assert/strict";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema catalog_import_private;
create table catalog_import_private.completed_migrations(name text primary key);
create table public.catalog_monsters(id uuid primary key default gen_random_uuid(),name text not null,level integer,hp bigint,exp bigint,source_id text unique,image_url text,image_link_monster_id uuid,deleted_at timestamptz);
create table public.catalog_items(id uuid primary key default gen_random_uuid(),name text not null,source_id text unique,image_url text);
alter table public.catalog_monsters enable row level security;create policy catalog_read on public.catalog_monsters for select to anon,authenticated using(deleted_at is null);
alter table public.catalog_items enable row level security;create policy catalog_read on public.catalog_items for select to anon,authenticated using(true);
grant select on public.catalog_monsters,public.catalog_items to anon,authenticated;
create table public.catalog_changes(id bigint generated always as identity primary key,entity_type text not null,entity_id uuid not null,entity_name text not null,operation text not null,changes jsonb not null,release_label text,changed_at timestamptz default now());
create table public.catalog_revision(singleton boolean primary key,revision bigint,updated_at timestamptz);insert into public.catalog_revision values(true,1,now());
grant select on public.catalog_revision to anon,authenticated;
create function public.can_review_catalog() returns boolean language sql stable as $$ select false $$;`);
await db.exec(fs.readFileSync("sql/076_catalog_maps.sql", "utf8"));
// 운영은 089 에서 맵 검사 조건을 넓혔다(그림 크기 없는 render 허용 등). 그 정의를 그대로 가져온다.
const c089 = fs.readFileSync("sql/089_no_monster_map_layouts.sql", "utf8").match(/ alter table public\.catalog_maps drop constraint[\s\S]*?\)\)\)\)\);/)[0];
await db.exec(c089);
await db.exec(fs.readFileSync("sql/076_catalog_maps.sql", "utf8"));
const sql = fs.readFileSync("sql/106_map_original_repairs.sql", "utf8");
const patches = JSON.parse(sql.match(/\$p\$(.*)\$p\$/s)[1]);
const q = async (text, args) => (await db.query(text, args)).rows;
const seed = async (pick = 0) => {
  await db.exec("delete from public.catalog_maps; delete from public.catalog_changes;");
  for (const f of patches) {
    const b = f.befores[Math.min(pick, f.befores.length - 1)];
    await db.query("insert into public.catalog_maps(source_id,name,render,minimap,portals,spawns) values($1,$2,$3,$4,$5,$6)",
      [f.id, `맵 ${f.id}`, b.render && JSON.stringify(b.render), b.minimap && JSON.stringify(b.minimap), JSON.stringify(b.portals), JSON.stringify(b.spawns)]);
  }
};
const same = async () => {
  for (const f of patches) {
    const [r] = await q("select render,minimap,portals,spawns from catalog_maps where source_id=$1", [f.id]);
    assert.deepEqual(r, f.after, `맵 ${f.id}`);
  }
};
await seed();
await db.exec(sql);
await same();
assert.equal((await q("select count(*)::int n from catalog_changes"))[0].n, patches.length);
await db.exec(sql);
assert.equal((await q("select count(*)::int n from catalog_changes"))[0].n, patches.length, "다시 실행해도 이력 그대로");
// 105 실행 뒤 상태로 시작해도 된다
await seed(1);
await db.exec(sql);
await same();
// 예상과 다르면 전체 멈춤
await seed();
const last = patches.at(-1);
await db.query("update public.catalog_maps set portals='[]' where source_id=$1", [last.id]);
await assert.rejects(db.exec(sql), new RegExp(String(last.id)));
await db.exec("rollback").catch(() => {});
const first = patches[0];
assert.deepEqual((await q("select render from catalog_maps where source_id=$1", [first.id]))[0].render, first.befores[0].render, "멈추면 앞 맵도 그대로");
// 작열하는 사막 → 바위 언덕 히든 포탈, 흰 바위 사막 → 벨라모아의 굴 히든 표시
const by = Object.fromEntries(patches.map(f => [f.id, f.after]));
assert.ok(by[260010400].portals.some(p => p.to === 260010401 && p.h === true), "작열하는 사막 히든 포탈");
assert.equal(by[260010300].portals.find(p => p.to === 260010301).h, true, "벨라모아의 굴 히든");
console.log(`sql/106 맵 ${patches.length}곳 검사 통과`);
