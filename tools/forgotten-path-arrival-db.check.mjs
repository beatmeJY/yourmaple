// sql/125 잊힌 길 → 영웅의 골짜기1 도착 포탈: 운영 값으로 적용·다른 포탈 그대로·재실행·예상과 다르면 멈춤.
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
// 2026-12-18 운영 공개 읽기 값(잊힌 길·영웅의 골짜기1) 그대로
const maps = [{"source_id": 610010005, "name": "잊힌 길", "render": {"h": 1410, "v": "gms/92", "w": 3570, "ox": -1778, "oy": -1051}, "portals": [{"h": true, "n": "portal1", "t": 1, "v": true, "x": -1536, "y": -761, "to": 610020000, "tp": ""}, {"h": true, "n": "portal2", "t": 1, "v": true, "x": -73, "y": 227, "to": 610010201, "tp": "portal3"}, {"h": true, "n": "portal3", "t": 1, "v": true, "x": 1492, "y": 147, "to": 610010004, "tp": "portal5"}, {"h": true, "n": "portal4", "t": 1, "v": true, "x": -1357, "y": 157, "to": 610010103, "tp": "A4_4"}, {"h": true, "n": "portal5", "t": 1, "v": true, "x": -1092, "y": -439, "to": 610010202, "tp": "B3_1"}, {"n": "portal6", "t": 1, "v": true, "x": 611, "y": -698, "to": 610010002, "tp": ""}]}, {"source_id": 610020000, "name": "영웅의 골짜기1", "render": {"h": 2160, "v": "gms/92", "w": 4191, "ox": -2022, "oy": -1686}, "portals": [{"h": false, "n": "CM1_AA", "t": 1, "v": true, "x": -1810, "y": 83, "to": 610010005, "tp": "portal1"}, {"h": true, "n": "portal1", "t": 1, "v": true, "x": 1882, "y": -1476, "to": 610020001, "tp": "CM2_A"}]}];
for (const m of maps) await db.query("insert into public.catalog_maps(source_id,name,render,portals) values($1,$2,$3,$4)", [m.source_id, m.name, JSON.stringify(m.render), JSON.stringify(m.portals)]);
const sql = fs.readFileSync("sql/125_forgotten_path_hero_valley_arrival.sql", "utf8");
const portals = async id => (await db.query("select portals from public.catalog_maps where source_id=$1", [id])).rows[0].portals;
const before = await portals(610010005);
assert.equal(before.find(p => p.n === "portal1").tp, "", "고치기 전엔 도착점 없음");
await db.exec(sql);
const after = await portals(610010005);
assert.equal(after.find(p => p.n === "portal1").tp, "CM1_AA");
assert.ok((await portals(610020000)).some(p => p.n === "CM1_AA" && p.to === 610010005), "도착 포탈이 실제로 있음");
assert.deepEqual(after.filter(p => p.n !== "portal1"), before.filter(p => p.n !== "portal1"), "다른 포탈은 그대로");
assert.deepEqual({ ...after.find(p => p.n === "portal1"), tp: "" }, before.find(p => p.n === "portal1"), "도착점만 바뀜");
const count = async () => (await db.query("select count(*)::int n from public.catalog_changes")).rows[0].n;
const rev = async () => (await db.query("select revision from public.catalog_revision")).rows[0].revision;
assert.equal(await count(), 1);
const r1 = await rev();
await db.exec(sql); // 다시 실행
assert.equal(await count(), 1, "다시 실행해도 이력 안 늘어남");
assert.equal(await rev(), r1, "다시 실행해도 버전 그대로");
// 도착점이 이미 다른 값이면 멈추고 그대로
await db.exec(`update public.catalog_maps set portals=jsonb_set(portals,'{0,tp}','"other"') where source_id=610010005`);
await assert.rejects(() => db.exec(sql), /이미 다른 값/);
await db.exec("rollback");
assert.equal((await portals(610010005))[0].tp, "other");
await db.close();
console.log("forgotten-path-arrival(sql/125): 도착 포탈 CM1_AA·다른 포탈 그대로·재실행·다른 값이면 멈춤 통과");
