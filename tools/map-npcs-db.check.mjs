// sql/102 검사(PGlite): NPC 표·맵 위 NPC 자리 — 공개 읽기·쓰기 막힘, 퀘스트 NPC 자동 등록, 맵 상세의 npcs(퀘스트 수),
// NPC 목록 검색(이름·번호·맵 이름·지역)·순서, NPC 상세(맵·시작/완료 퀘스트, 지운 퀘스트 제외), 다시 실행해도 안전한지,
// 데이터 SQL(npcs.sql 모양)이 102 없이 멈추는지·관리자가 고친 이름을 지키는지 본다.
// 로컬에 비공개 도구가 만든 실제 data/local/map-collect2/npcs.sql 이 있으면 두 번 적용해 본다.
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
await db.exec(fs.readFileSync("sql/077_catalog_quests.sql", "utf8"));
// 079 의 지운 퀘스트 칸만(다른 내용은 이 검사와 무관)
await db.exec(`alter table public.catalog_quests add column if not exists deleted_at timestamptz;`);
await db.exec(`insert into public.catalog_maps(source_id,name,street_name) values(100000000,'헤네시스','빅토리아로드'),(100010000,'헤네시스동쪽언덕','빅토리아로드'),(101000000,'엘리니아','빅토리아로드');
insert into public.catalog_quests(source_id,name,min_level,start_npc,end_npc,region) values
 (1000,'달팽이 사냥',8,'{"id":1012100,"n":"헬레나","v":"gms/62"}','{"id":1012100,"n":"헬레나"}','헤네시스'),
 (1001,'헬레나의 부탁',20,'{"id":1012100,"n":"헬레나"}','{"id":1012101,"n":"마야","v":"이상한값"}','헤네시스'),
 (1002,'지운 퀘스트',5,'{"id":1012100,"n":"헬레나"}',null,'헤네시스'),
 (1003,'이름 없는 NPC',5,'{"id":555}',null,null);
update public.catalog_quests set deleted_at=now() where source_id=1002;`);

const sql = fs.readFileSync("sql/102_catalog_npcs.sql", "utf8");
// 데이터 SQL 모양(비공개 도구 build_map_npcs.py 와 같은 문장)
const data = `begin;
do $$ begin if not exists (select 1 from catalog_import_private.completed_migrations where name='102_catalog_npcs') then
  raise exception 'sql/102_catalog_npcs.sql 을 먼저 실행해 주세요.'; end if; end $$;
insert into public.catalog_npcs(source_id,name,image_v) values
(1012100,'헬레나','gms/62'),(1012111,'브루스','gms/62'),(9900000,'고친 이름 대상','gms/83')
on conflict(source_id) do update set name=case when catalog_npcs.name_source='operator' then catalog_npcs.name else excluded.name end, image_v=coalesce(excluded.image_v,catalog_npcs.image_v)
where (catalog_npcs.name_source<>'operator' and catalog_npcs.name is distinct from excluded.name) or (excluded.image_v is not null and catalog_npcs.image_v is distinct from excluded.image_v);
update public.catalog_maps m set npcs=v.npcs from (values
(100000000,'[{"id":1012100,"x":4900,"y":454},{"id":1012111,"x":4168,"y":484},{"id":4242,"x":1,"y":1}]'::jsonb),
(100010000,'[{"id":1012111,"x":100,"y":-55}]'::jsonb),
(101000000,'[]'::jsonb)
) v(source_id,npcs) where m.source_id=v.source_id and m.npcs is distinct from v.npcs;
select catalog_import_private.sync_quest_npcs();
update public.catalog_revision set revision=revision+1, updated_at=now() where singleton;
commit;`;
await assert.rejects(db.exec(data), /102_catalog_npcs/, "102 전에는 데이터 SQL이 멈춘다");
await db.exec("rollback").catch(() => {});

await db.exec(sql);
await db.exec(sql); // 다시 실행해도 안전
const q = async (text, args) => (await db.query(text, args)).rows;
// 102 만 실행해도 퀘스트 NPC 가 들어간다(지운 퀘스트·이름 없는 NPC는 빼고, 이상한 그림 버전은 비움)
assert.deepEqual((await q("select source_id,name,image_v from catalog_npcs order by source_id")).map(r => [r.source_id, r.name, r.image_v]),
  [[1012100, "헬레나", "gms/62"], [1012101, "마야", null]]);

await db.exec(`update public.catalog_npcs set name='헬레나 언니',name_source='operator' where source_id=1012100`);
await db.exec(data);
await db.exec(data); // 두 번째는 바뀌는 것 없음
assert.equal((await q("select name from catalog_npcs where source_id=1012100"))[0].name, "헬레나 언니", "관리자가 고친 이름은 그대로");
assert.equal((await q("select count(*)::int n from catalog_npcs"))[0].n, 4);
const rev = (await q("select revision::int r from catalog_revision"))[0].r;
assert.ok(rev >= 4, "revision 이 올라간다");

// 공개 읽기·쓰기 막힘
await db.exec("set role anon");
assert.equal((await q("select count(*)::int n from catalog_npcs"))[0].n, 4);
await assert.rejects(db.exec("insert into catalog_npcs(source_id,name) values(1,'x')"));
await assert.rejects(db.exec("update catalog_npcs set name='x'"));
await assert.rejects(db.exec("update catalog_maps set npcs='[]'"));

// 맵 상세: NPC 표에 있는 것만(4242 빠짐), 순서 유지, 시작 퀘스트 수(지운 퀘스트 제외)
const detail = async sid => (await q("select public.catalog_map_detail(null,$1) d", [sid]))[0].d;
let d = await detail(100000000);
assert.deepEqual(d.npcs.map(n => [n.id, n.name, n.x, n.y, n.quests]), [[1012100, "헬레나 언니", 4900, 454, 2], [1012111, "브루스", 4168, 484, 0]]);
assert.equal(d.npcs[0].v, "gms/62");
assert.ok(Array.isArray(d.portals) && Array.isArray(d.spawns) && d.map.name === "헤네시스", "기존 칸 그대로");
assert.deepEqual((await detail(101000000)).npcs, []);

// NPC 목록
const search = async (text, page = 0) => (await q("select public.catalog_search_npcs($1,$2) r", [text, page]))[0].r;
let r = await search("");
assert.equal(r.total, 4);
assert.deepEqual(r.rows.map(x => x.source_id), [1012111, 1012100, 9900000, 1012101], "맵에 있는 NPC 먼저(이름 순), 맵 없는 NPC 뒤");
const bruce = r.rows[0];
assert.equal(bruce.map_count, 2);
assert.equal(bruce.first_map.source_id, 100000000);
assert.equal(r.rows.find(x => x.source_id === 1012100).quest_count, 2, "시작·완료 합쳐 한 번씩(지운 퀘스트 제외)");
assert.equal(r.rows.find(x => x.source_id === 1012101).quest_count, 1);
assert.equal((await search("브 루스")).total, 1, "띄어쓰기 무시");
assert.equal((await search("1012101")).rows[0].name, "마야", "번호로");
assert.deepEqual((await search("동쪽언덕")).rows.map(x => x.source_id), [1012111], "맵 이름으로");
assert.equal((await search("빅토리아")).total, 2, "지역 이름으로");
assert.equal((await search("", 1)).rows.length, 0);

// NPC 상세
const npc = async sid => (await q("select public.catalog_npc_detail($1) d", [sid]))[0].d;
d = await npc(1012100);
assert.equal(d.npc.name, "헬레나 언니");
assert.deepEqual(d.maps.map(m => [m.source_id, m.x, m.y]), [[100000000, 4900, 454]]);
assert.deepEqual(d.start_quests.map(x => x.source_id), [1000, 1001], "지운 퀘스트 제외, 레벨 순");
assert.deepEqual(d.end_quests.map(x => x.source_id), [1000]);
d = await npc(1012111);
assert.deepEqual(d.maps.map(m => m.source_id).sort(), [100000000, 100010000]);
assert.deepEqual(d.start_quests, []);
assert.equal(await npc(123), null);
await db.exec("reset role");

// 실제 데이터 SQL(있으면): 두 번 적용, 맵 이름이 실제로 맞는지 표본 확인
const real = "data/local/map-collect2/npcs.sql";
if (fs.existsSync(real)) {
  const text = fs.readFileSync(real, "utf8");
  const ids = [...new Set([...text.matchAll(/^\((\d{6,9}),'\[/gm)].map(m => Number(m[1])))];
  await db.exec(`insert into public.catalog_maps(source_id,name) select x,'맵 '||x from unnest('{${ids.join(",")}}'::integer[]) x on conflict do nothing`);
  await db.exec(text);
  const n1 = (await q("select count(*)::int n from catalog_npcs"))[0].n;
  await db.exec(text);
  assert.equal((await q("select count(*)::int n from catalog_npcs"))[0].n, n1, "다시 실행해도 개수 그대로");
  const placed = (await q("select sum(jsonb_array_length(npcs))::int n from catalog_maps"))[0].n;
  assert.ok(n1 > 500 && placed > 800, `실제 NPC ${n1}명·자리 ${placed}개`);
  d = await detail(100000000);
  assert.ok(d.npcs.length >= 10 && d.npcs.every(n => n.name), "헤네시스에 NPC 여러 명, 이름 있음");
  console.log(`실제 NPC SQL: NPC ${n1}명 · 자리 ${placed}개 · 헤네시스 ${d.npcs.length}명`);
}
// sql/104: 같은 결과를 더 빨리(운영에서 102 빈 검색이 시간 초과). 102 결과와 똑같은지 비교한다.
const queries = ["", "헬레나", "브 루스", "1012101", "동쪽언덕", "빅토리아", "헤네시스", "없는이름zz"];
const timed = async () => { const out = []; const t = Date.now(); for (const text of queries) for (const page of [0, 1]) out.push(await search(text, page)); return { out, ms: Date.now() - t }; };
const before = await timed();
const sql104 = fs.readFileSync("sql/104_catalog_npc_search_fast.sql", "utf8");
await db.exec(sql104);
await db.exec(sql104); // 다시 실행해도 안전
const after = await timed();
assert.deepEqual(after.out, before.out, "104 결과가 102 와 같다");
assert.ok(before.out[0].total > 0);
console.log(`sql/104 NPC 검색: 102 ${before.ms}ms → 104 ${after.ms}ms (같은 결과, 검색 ${queries.length * 2}번)`);
console.log("sql/102 NPC 검사 통과");
