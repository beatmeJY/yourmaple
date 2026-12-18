// sql/126 위험의 길·수치의 동굴 원본 포탈(함정 포탈 제외): 운영 값으로 적용·도착점·재실행·충돌 롤백.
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
// 2026-12-18 운영 공개 읽기 값(산비탈 초입·위험의 길·산비탈 후반부·수치의 동굴) 그대로
const maps = [{"source_id": 610020002, "name": "산비탈 초입", "render": {"h": 2426, "v": "gms/92", "w": 2746, "ox": -1557, "oy": -2309}, "portals": [{"h": true, "n": "portal1", "t": 2, "v": true, "x": -192, "y": -2000, "to": 610020004, "tp": "CM5_1"}, {"h": true, "n": "portal2", "t": 1, "v": true, "x": 183, "y": 39, "to": 610020001, "tp": "portal1"}, {"h": true, "n": "portal3", "t": 1, "v": true, "x": -1355, "y": -1693, "to": 610020003, "tp": "CM4_1"}, {"h": true, "n": "CM3_3", "t": 1, "v": true, "x": -43, "y": -638, "to": 610020010, "tp": "CC_1w"}, {"h": true, "n": "CM3_2", "t": 1, "v": true, "x": -1196, "y": -938, "to": 610020011, "tp": "CC_2w"}]}, {"source_id": 610020004, "name": "위험의 길", "render": {"h": 3202, "v": "gms/62", "w": 2716, "ox": -990, "oy": -2968}, "portals": [{"h": false, "n": "CM3_c3", "t": 3, "v": true, "x": 185, "y": 498, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c4", "t": 3, "v": true, "x": 798, "y": 498, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c5", "t": 3, "v": true, "x": 84, "y": 498, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c7", "t": 3, "v": true, "x": -630, "y": 498, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c8", "t": 3, "v": true, "x": -732, "y": 498, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c9", "t": 3, "v": true, "x": -936, "y": 498, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c10", "t": 3, "v": true, "x": -1038, "y": 498, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c11", "t": 3, "v": true, "x": 1716, "y": 499, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c12", "t": 3, "v": true, "x": 287, "y": 498, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c13", "t": 3, "v": true, "x": -1140, "y": 498, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c14", "t": 3, "v": true, "x": -528, "y": 498, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c16", "t": 3, "v": true, "x": -426, "y": 498, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c17", "t": 3, "v": true, "x": -120, "y": 498, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c20", "t": 3, "v": true, "x": -18, "y": 498, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM5_1", "t": 1, "v": true, "x": -185, "y": -158, "to": 610020002, "tp": "portal1"}, {"h": false, "n": "CM3_c23", "t": 3, "v": true, "x": 900, "y": 498, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c30", "t": 3, "v": true, "x": 390, "y": 498, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c31", "t": 3, "v": true, "x": 1512, "y": 499, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c32", "t": 3, "v": true, "x": 1614, "y": 499, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c33", "t": 3, "v": true, "x": 1819, "y": 499, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c24", "t": 3, "v": true, "x": 492, "y": 498, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c25", "t": 3, "v": true, "x": 1104, "y": 498, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c26", "t": 3, "v": true, "x": 1002, "y": 498, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c27", "t": 3, "v": true, "x": 1410, "y": 499, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c28", "t": 3, "v": true, "x": 1206, "y": 499, "to": 610020001, "tp": "CM2_A"}, {"h": false, "n": "CM3_c29", "t": 3, "v": true, "x": 1308, "y": 499, "to": 610020001, "tp": "CM2_A"}, {"n": "portal1", "t": 2, "v": true, "x": -846, "y": -2175, "to": 610020005, "tp": ""}]}, {"source_id": 610020005, "name": "산비탈 후반부", "render": {"h": 1888, "v": "gms/92", "w": 2188, "ox": -472, "oy": -2072}, "portals": [{"h": false, "n": "CM3_c11", "t": 3, "v": true, "x": 84, "y": 498, "to": 610020002, "tp": "portal1"}, {"h": true, "n": "portal1", "t": 2, "v": true, "x": 482, "y": -1765, "to": 610020006, "tp": "portal2"}, {"h": true, "n": "portal2", "t": 1, "v": true, "x": 70, "y": -333, "to": 610020003, "tp": ""}, {"h": true, "n": "CM6_2", "t": 1, "v": true, "x": 1427, "y": -456, "to": 610020004, "tp": "portal1"}, {"h": true, "n": "CM6_3", "t": 1, "v": true, "x": 1425, "y": -817, "to": 610020014, "tp": "CC_5w"}, {"h": true, "n": "CM6_4", "t": 1, "v": true, "x": -8, "y": -1356, "to": 610020015, "tp": "CC_6w"}]}, {"source_id": 610020012, "name": "수치의 동굴", "render": {"h": 834, "v": "gms/92", "w": 2259, "ox": -361, "oy": -477}, "portals": []}];
for (const m of maps) await db.query("insert into public.catalog_maps(source_id,name,render,portals) values($1,$2,$3,$4)", [m.source_id, m.name, JSON.stringify(m.render), JSON.stringify(m.portals)]);
const sql = fs.readFileSync("sql/126_danger_path_shame_cave_portals.sql", "utf8");
const portals = async id => (await db.query("select portals from public.catalog_maps where source_id=$1", [id])).rows[0].portals;
const render = async id => (await db.query("select render from public.catalog_maps where source_id=$1", [id])).rows[0].render;
const others = [await portals(610020002), await portals(610020005)];
assert.ok((await portals(610020004)).some(p => p.n.startsWith("CM3_c")), "고치기 전엔 함정 포탈 있음");
assert.equal((await portals(610020012)).length, 0, "고치기 전 수치의 동굴 포탈 없음");
await db.exec(sql);
const danger = await portals(610020004), cave = await portals(610020012);
assert.deepEqual(danger.map(p => p.n), ["CM5_1", "CM5_2", "portal1"], "올라가는 포탈 3개만, 함정 포탈 없음");
assert.deepEqual(cave.map(p => `${p.n}>${p.to}:${p.tp}`), ["CC_3w>610020004:CM5_2"]);
// 도착점이 서로 이어지고 실제로 있는지
for (const [from, list] of [[610020004, danger], [610020012, cave]]) for (const p of list) assert.ok((await portals(p.to)).some(q => q.n === p.tp && q.to === from), `${from} ${p.n} → ${p.to}:${p.tp}`);
// 자리가 맵 그림 안
for (const [id, list] of [[610020004, danger], [610020012, cave]]) { const r = await render(id); for (const p of list) assert.ok(p.x >= r.ox && p.x <= r.ox + r.w && p.y >= r.oy && p.y <= r.oy + r.h, `${id} ${p.n} 그림 안`); }
assert.deepEqual([await portals(610020002), await portals(610020005)], others, "산비탈 초입·후반부는 그대로");
const count = async () => (await db.query("select count(*)::int n from public.catalog_changes")).rows[0].n;
const rev = async () => (await db.query("select revision from public.catalog_revision")).rows[0].revision;
assert.equal(await count(), 2);
const r1 = await rev();
await db.exec(sql); // 다시 실행
assert.equal(await count(), 2, "다시 실행해도 이력 안 늘어남");
assert.equal(await rev(), r1, "다시 실행해도 버전 그대로");
// 예상과 다르면 전체 롤백(수치의 동굴에 다른 포탈이 생긴 경우)
await db.exec(`update public.catalog_maps set portals='[]' where source_id=610020004`);
await db.exec(`update public.catalog_maps set portals='[{"n":"x","to":610020004,"tp":""}]' where source_id=610020012`);
await assert.rejects(() => db.exec(sql), /예상과 다릅니다/);
await db.exec("rollback");
assert.deepEqual(await portals(610020004), [], "실패하면 위험의 길도 안 바뀜");
await db.close();
console.log("danger-path(sql/126): 위험의 길 3개·수치의 동굴 1개·도착점·그림 안·재실행·충돌 롤백 통과");
