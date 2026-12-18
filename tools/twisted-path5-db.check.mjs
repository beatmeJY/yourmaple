// sql/124 뒤틀린 길5 원본 포탈 복구: 운영 값으로 적용·도착점·재실행·충돌 롤백.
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
// 2026-12-18 운영 공개 읽기 값(뒤틀린 길2·3·4·5, 갈림길3) 그대로
const maps = [{"source_id": 610010101, "name": "뒤틀린 길2", "render": {"h": 579, "v": "gms/92", "w": 3952, "ox": -2013, "oy": -101}, "portals": [{"h": false, "n": "A2_3", "t": 1, "v": true, "x": -668, "y": 202, "to": 610010100, "tp": "A1_2"}, {"h": false, "n": "A2_4", "t": 1, "v": true, "x": 137, "y": 199, "to": 610010201, "tp": "portal5"}, {"h": true, "n": "portal1", "t": 1, "v": true, "x": -1606, "y": 208, "to": 610010003, "tp": "portal2"}, {"n": "portal2", "t": 1, "v": true, "x": 980, "y": 203, "to": 610010102, "tp": "A3_8"}, {"h": true, "n": "portal3", "t": 1, "v": true, "x": 1610, "y": 208, "to": 610010200, "tp": "B1_7"}]}, {"source_id": 610010102, "name": "뒤틀린 길3", "render": {"h": 579, "v": "gms/92", "w": 3952, "ox": -2013, "oy": -101}, "portals": [{"h": false, "n": "A3_2", "t": 1, "v": true, "x": -1468, "y": 199, "to": 610010200, "tp": "B1_4"}, {"h": false, "n": "A3_8", "t": 1, "v": true, "x": 965, "y": 215, "to": 610010101, "tp": "A2_3"}, {"n": "portal1", "t": 1, "v": true, "x": 1608, "y": 210, "to": 610010003, "tp": "portal3"}, {"n": "portal2", "t": 1, "v": true, "x": 116, "y": 214, "to": 610010201, "tp": "portal4"}, {"n": "portal3", "t": 1, "v": true, "x": -671, "y": 215, "to": 610010101, "tp": "A2_4"}]}, {"source_id": 610010103, "name": "뒤틀린 길4", "render": {"h": 577, "v": "gms/92", "w": 3952, "ox": -2013, "oy": -99}, "portals": [{"h": false, "n": "A4_2", "t": 1, "v": true, "x": -1558, "y": 205, "to": 610010202, "tp": "B3_5"}, {"h": false, "n": "A4_3", "t": 1, "v": true, "x": -753, "y": 215, "to": 610010004, "tp": "portal2"}, {"h": false, "n": "A4_4", "t": 1, "v": true, "x": 111, "y": 201, "to": 610010005, "tp": "portal4"}, {"h": false, "n": "A4_8", "t": 1, "v": true, "x": 976, "y": 211, "to": 610010004, "tp": "portal4"}, {"n": "portal1", "t": 1, "v": true, "x": 1661, "y": 214, "to": 610010104, "tp": ""}]}, {"source_id": 610010104, "name": "뒤틀린 길5", "render": {"h": 578, "v": "gms/92", "w": 3952, "ox": -2013, "oy": -100}, "portals": [{"h": true, "n": "A5_4", "t": 1, "v": true, "x": 50, "y": 204, "to": 610010103, "tp": "portal1"}, {"h": true, "n": "A5_3", "t": 1, "v": true, "x": -819, "y": 198, "to": 610010202, "tp": "B3_2"}]}, {"source_id": 610010202, "name": "갈림길3", "render": {"h": 1117, "v": "gms/92", "w": 2422, "ox": -1274, "oy": -760}, "portals": [{"h": true, "n": "B3_4", "t": 1, "v": true, "x": -982, "y": 144, "to": 610010003, "tp": "portal6"}, {"h": true, "n": "B3_1", "t": 1, "v": true, "x": -561, "y": -399, "to": 610010005, "tp": "portal5"}, {"h": true, "n": "B3_2", "t": 1, "v": true, "x": -213, "y": -403, "to": 610010104, "tp": "A5_3"}, {"h": true, "n": "B3_3", "t": 1, "v": true, "x": 125, "y": -459, "to": 610010102, "tp": "portal1"}, {"h": true, "n": "B3_5", "t": 1, "v": true, "x": 237, "y": 141, "to": 610010103, "tp": "A4_2"}, {"h": true, "n": "B3_6", "t": 1, "v": true, "x": 910, "y": 143, "to": 610010103, "tp": "A4_8"}, {"h": true, "n": "B3_7", "t": 1, "v": true, "x": -348, "y": 140, "to": 610010101, "tp": "portal2"}, {"c": true, "h": false, "n": "sB3_1", "t": 8, "v": true, "x": 592, "y": -454, "to": 610010005, "tp": "portal6"}]}];
for (const m of maps) await db.query("insert into public.catalog_maps(source_id,name,render,portals) values($1,$2,$3,$4)", [m.source_id, m.name, JSON.stringify(m.render), JSON.stringify(m.portals)]);
const sql = fs.readFileSync("sql/124_twisted_path5_portals.sql", "utf8");
const portals = async id => (await db.query("select portals from public.catalog_maps where source_id=$1", [id])).rows[0].portals;
const before4 = await portals(610010103);
await db.exec(sql);
const p5 = await portals(610010104);
assert.deepEqual(p5.map(p => p.n), ["A5_2","A5_3","A5_4","A5_8","A5_9"], "원본 포탈 5개");
assert.ok(p5.every(p => p.h === false && p.t === 1), "뒤틀린 길1~4 처럼 보이는 포탈");
assert.deepEqual(p5.map(p => `${p.to}:${p.tp}`), ["610010102:portal3","610010202:B3_2","610010103:A4_4","610010103:portal1","610010101:A2_4"]);
// 도착점 이름이 실제로 그 맵에 있는지
for (const p of p5) assert.ok((await portals(p.to)).some(q => q.n === p.tp), `${p.n} 도착점 ${p.to}:${p.tp}`);
const after4 = await portals(610010103);
assert.equal(after4.find(p => p.n === "portal1").tp, "A5_8", "뒤틀린 길4 → 길5 도착점");
assert.deepEqual(after4.filter(p => p.n !== "portal1"), before4.filter(p => p.n !== "portal1"), "길4 나머지 포탈은 그대로");
const changes = (await db.query("select count(*)::int n from public.catalog_changes")).rows[0].n;
const rev = (await db.query("select revision from public.catalog_revision")).rows[0].revision;
assert.equal(changes, 2);
await db.exec(sql); // 다시 실행
assert.equal((await db.query("select count(*)::int n from public.catalog_changes")).rows[0].n, 2, "다시 실행해도 이력 안 늘어남");
assert.equal((await db.query("select revision from public.catalog_revision")).rows[0].revision, rev, "다시 실행해도 버전 그대로");
// 예상과 다른 상태면 전체 롤백
await db.exec(`update public.catalog_maps set portals='[{"n":"A5_4","t":1,"v":true,"h":true,"x":50,"y":204,"to":610010103,"tp":"portal1"},{"n":"X","t":1,"to":610010103,"tp":""}]' where source_id=610010104`);
await db.exec(`update public.catalog_maps set portals=jsonb_set(portals,'{4,tp}','""') where source_id=610010103`);
await assert.rejects(() => db.exec(sql), /뒤틀린 길5 포탈이 예상과 다릅니다/);
await db.exec("rollback");
assert.equal((await portals(610010103))[4].tp, "", "실패하면 길4 도 안 바뀜");
await db.close();
console.log("twisted-path5(sql/124): 원본 포탈 5개·도착점·길4 도착점·재실행·충돌 롤백 통과");
