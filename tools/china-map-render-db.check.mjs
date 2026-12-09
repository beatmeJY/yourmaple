// sql/108 검사(PGlite): 중국 맵 12곳 그림·좌표가 보정값으로 바뀌고, 재실행·예상과 다른 자료를 지키는지.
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
// 089 가 그림 버전에 vms/0.17 같은 점 번호를 허용한다.
await db.exec(fs.readFileSync("sql/089_no_monster_map_layouts.sql", "utf8").match(/ alter table public\.catalog_maps drop constraint[\s\S]*?\)\)\)\)\);/)[0]);
const sql = fs.readFileSync("sql/108_china_map_renders.sql", "utf8");
const patches = JSON.parse(sql.match(/\$p\$([\s\S]*?)\$p\$/)[1]);
for (const p of patches) {
  const b = p.before;
  await db.query("insert into public.catalog_maps(source_id,name,render,minimap,portals,spawns) values($1,$2,$3,$4,$5,$6)",
    [p.id, "맵" + p.id, b.render && JSON.stringify(b.render), b.minimap && JSON.stringify(b.minimap), JSON.stringify(b.portals ?? []), JSON.stringify(b.spawns ?? [])]);
}
await db.exec(sql); await db.exec(sql);
for (const p of patches) {
  const [r] = (await db.query("select render,minimap,portals,spawns from catalog_maps where source_id=$1", [p.id])).rows;
  assert.deepEqual(r.render, p.after.render); assert.deepEqual(r.minimap, p.after.minimap); assert.deepEqual(r.portals, p.after.portals);
  if (p.after.spawns) assert.deepEqual(r.spawns, p.after.spawns);
}
assert.equal((await db.query("select count(*)::int n from catalog_changes")).rows[0].n, patches.length);
await db.query("update catalog_maps set render=null, portals='[]' where source_id=701010600");
await assert.rejects(db.exec(sql));
console.log(`sql/108 중국 맵 ${patches.length}곳 검사 통과`);
