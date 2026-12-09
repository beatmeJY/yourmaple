// PGlite: 동쪽풀숲 이미지 불일치 교정·원본 연결 보존·재실행·충돌/이력 실패 원자성.
import fs from 'node:fs';import assert from 'node:assert/strict';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');const db=new PGlite();
const sql=fs.readFileSync('sql/094_east_henesys_map_frame.sql','utf8');
try{
 await db.exec(`create table catalog_maps(id uuid primary key default gen_random_uuid(),source_id int,name text,render jsonb,minimap jsonb,portals jsonb,spawns jsonb);create table catalog_changes(entity_type text,entity_id uuid,entity_name text,operation text,changes jsonb,release_label text);create table catalog_revision(singleton bool,revision int,updated_at timestamptz);insert into catalog_revision values(true,1,now());
 insert into catalog_maps(source_id,name,render,minimap,portals,spawns)values(100020000,'헤네시스동쪽풀숲','{"v":"gms/92","ox":-741,"oy":-370,"w":2331,"h":906}','{"v":"gms/92","cx":800,"cy":490,"w":2427,"h":1104}','[{"n":"west00","to":100010000},{"n":"MD00","to":100020100},{"n":"portal1","to":100030000}]','[{"x":995,"y":275}]'),(42,'무관한 맵',null,null,'[]','[]');`);
 const read=async()=> (await db.query('select * from catalog_maps order by source_id')).rows;
 const before=await read();await db.exec('alter table catalog_changes add constraint reject_history check(false) not valid');await assert.rejects(db.exec(sql),e=>e.code==='23514');assert.deepEqual(await read(),before);await db.exec('alter table catalog_changes drop constraint reject_history');
 await db.exec(sql);const after=await read(),row=after[1];assert.deepEqual(after[0],before[0]);assert.deepEqual(row.portals,before[1].portals);assert.deepEqual(row.spawns,before[1].spawns);assert.deepEqual(row.render,{v:'gms/92',ox:-747,oy:-413,w:2330,h:979});assert.equal(row.minimap.cy,563);
 await db.exec(sql);assert.deepEqual(await read(),after);assert.equal((await db.query('select count(*)::int n from catalog_changes')).rows[0].n,1);assert.equal((await db.query('select revision from catalog_revision')).rows[0].revision,2);
 await db.exec(`update catalog_maps set render=jsonb_set(render,'{ox}','-999') where source_id=100020000`);const changed=await read();await assert.rejects(db.exec(sql),/예상과 다릅니다/);assert.deepEqual(await read(),changed);
 console.log('동쪽풀숲 SQL094: 이미지 기준·포탈/몬스터/무관맵 보존·재실행·충돌/이력 실패 원자성 통과');
}finally{await db.close();}
