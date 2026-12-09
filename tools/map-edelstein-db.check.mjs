import fs from 'node:fs';import assert from 'node:assert/strict';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');const db=new PGlite();const sql=fs.readFileSync('sql/099_edelstein_map_positions.sql','utf8'),p=JSON.parse(sql.split('$fixes$')[1]);
try{
 await db.exec(`create table catalog_maps(id uuid primary key default gen_random_uuid(),source_id int unique,name text,render jsonb,minimap jsonb,portals jsonb,spawns jsonb);create table catalog_monsters(id uuid primary key default gen_random_uuid(),source_id text unique);create table catalog_map_monsters(map_id uuid,monster_id uuid,source text,max_count int,primary key(map_id,monster_id));create table catalog_changes(entity_type text,entity_id uuid,entity_name text,operation text,changes jsonb,release_label text);create table catalog_revision(singleton bool,revision int,updated_at timestamptz);insert into catalog_revision values(true,1,now());`);
 for(const f of p.maps)await db.query('insert into catalog_maps(source_id,name,render,minimap,portals,spawns) values($1,$2,$3,$4,$5,$6)',[f.id,'운영자 이름',...['render','minimap','portals','spawns'].map(k=>JSON.stringify(f.before[k]))]);
 await db.query('insert into catalog_maps(source_id,name,portals) values(101000000,$1,$2)',['엘리니아',JSON.stringify(p.ellinia.before)]);
 for(const m of new Set(p.maps.flatMap(f=>f.links.map(l=>l.m))))await db.query('insert into catalog_monsters(source_id)values($1)',[m]);
 const fixture=p.maps.find(f=>f.links.length);await db.query("insert into catalog_map_monsters select mp.id,mo.id,'operator',999 from catalog_maps mp,catalog_monsters mo where mp.source_id=$1 and mo.source_id=$2",[fixture.id,fixture.links[0].m]);
 const snapshot=async()=>{const out={};for(const table of ['catalog_maps','catalog_map_monsters','catalog_changes','catalog_revision'])out[table]=(await db.query(`select * from ${table}`)).rows;return out};const before=await snapshot();
 await db.exec('alter table catalog_changes add constraint reject_history check(false) not valid');await assert.rejects(db.exec(sql),e=>e.code==='23514');assert.deepEqual(await snapshot(),before);await db.exec('alter table catalog_changes drop constraint reject_history');
 await db.exec(sql);for(const f of p.maps){const r=(await db.query('select * from catalog_maps where source_id=$1',[f.id])).rows[0];assert.equal(r.name,'운영자 이름');for(const k of ['render','minimap','portals','spawns'])assert.deepEqual(r[k],f.after[k]);}
 assert.equal((await db.query("select max_count from catalog_map_monsters where source='operator'")).rows[0].max_count,999);
 assert.equal((await db.query('select portals from catalog_maps where source_id=101000000')).rows[0].portals.find(q=>q.to===104020130).u,'image_version_unverified');
 const after=await snapshot();await db.exec(sql);assert.deepEqual(await snapshot(),after);
 const first=p.maps[0];await db.query("update catalog_maps set spawns='[{\"m\":\"operator\",\"x\":1,\"y\":2}]' where source_id=$1",[first.id]);const conflict=await snapshot();await assert.rejects(db.exec(sql),/예상과 다릅니다/);assert.deepEqual(await snapshot(),conflict);
 assert.equal(p.maps.length,38);assert.deepEqual(p.excluded,[310030110]);for(const f of p.maps){for(const s of f.after.spawns){assert.ok(/^\d+$/.test(s.m));const r=f.after.render;assert.ok(s.x>=r.ox&&s.x<=r.ox+r.w&&s.y>=r.oy&&s.y<=r.oy+r.h);}}
 console.log('SQL099: 38맵 좌표/몬스터·이름/운영자 연결 보존·재실행·충돌/이력 원자성·이미지 불일치 제외 통과');
}finally{await db.close()}
