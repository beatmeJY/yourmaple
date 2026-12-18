// 갈림길 포탈 복구: 실제 공개 값 형태, 복수 입구, 조건 포탈, 재실행·충돌 롤백을 검증한다.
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
await db.exec(fs.readFileSync("sql/076_catalog_maps.sql", "utf8"));

const render = JSON.stringify({v:"gms/92",ox:-1274,oy:-760,w:2422,h:1117});
const oldPortals = [
  {n:"B3_4",t:1,v:true,h:true,x:-982,y:144,to:610010003,tp:"portal6"},
  {n:"B3_1",t:1,v:true,h:true,x:-561,y:-399,to:610010005,tp:"portal5"}
];
const base = [
  [610010000,[{n:"portal3",to:610010200,tp:""},{n:"portal4",to:610010201,tp:""}]],
  [610010003,[{n:"portal6",to:610010202,tp:""}]],
  [610010005,[{n:"portal5",to:610010202,tp:""},{n:"portal6",to:610010002,tp:""}]],
  [610010102,[{n:"A3_2",to:610010200,tp:""},{n:"portal1",to:610010003,tp:"portal3"}]],
  [610010103,[{n:"A4_2",to:610010202,tp:""},{n:"A4_8",to:610010004,tp:"portal4"}]],
  [610010104,[{n:"A5_4",to:610010103,tp:"portal1"}]],
  [610010202,oldPortals],
  [610010101,[{n:"portal2",to:610010102,tp:"A3_8"}]],
  [610010200,[]],[610010201,[]],
];
for(const [id, portals] of base) {
  await db.query("insert into public.catalog_maps(source_id,name,render,portals) values($1,$2,$3,$4)", [id,String(id),render,JSON.stringify(portals)]);
}
const sql = fs.readFileSync("sql/120_crossroads_portals.sql","utf8");
const mapPortals = async id => (await db.query("select portals from catalog_maps where source_id=$1",[id])).rows[0].portals;
const changes = async () => (await db.query("select count(*)::int as n from catalog_changes")).rows[0].n;
await db.exec(sql);
const ports = await mapPortals(610010202);
assert.equal(ports.length,8);
assert.deepEqual(ports.filter(p=>p.to===610010103).map(p=>[p.n,p.tp]),[["B3_5","A4_2"],["B3_6","A4_8"]]);
assert.ok(ports.some(p=>p.n==="sB3_1"&&p.c&&p.tp==="portal6"));
assert.equal((await mapPortals(610010104)).find(p=>p.n==="A5_3").tp,"B3_2");
assert.equal((await mapPortals(610010003))[0].tp,"B3_4");
assert.equal((await mapPortals(610010005))[0].tp,"B3_1");
assert.equal((await mapPortals(610010103))[0].tp,"B3_5");
assert.equal((await mapPortals(610010000))[0].tp,"B1_5_o");
assert.equal((await mapPortals(610010102))[0].tp,"B1_4");
const detail = (await db.query("select public.catalog_map_detail(p_source_id=>610010202) as data")).rows[0].data;
assert.equal(detail.portals.length,8,"공개 상세의 이동 포탈도 8개");
assert.equal(await changes(),7);
await db.exec(sql);
assert.deepEqual(await mapPortals(610010202),ports);
assert.equal(await changes(),7,"재실행 이력 중복 없음");
// 도착점에 다른 교정값이 들어 있으면 다른 맵의 선행 변경도 롤백.
await db.query("update catalog_maps set portals=jsonb_set(portals,'{0,tp}',to_jsonb('conflict'::text)) where source_id=610010103");
await db.query("update catalog_maps set portals=jsonb_set(portals,'{0,tp}',to_jsonb(''::text)) where source_id=610010003");
await assert.rejects(db.exec(sql),/기존 도착점과 충돌/);
await db.exec("rollback").catch(()=>{});
assert.equal((await mapPortals(610010003))[0].tp,"","실패 시 앞 맵 변경도 롤백");
assert.equal(await changes(),7);
await db.close();
console.log("갈림길3 포탈 8개·연결·조건·공개 상세·재실행·충돌 검사 통과");
