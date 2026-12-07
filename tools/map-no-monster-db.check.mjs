// PGlite: 실제 367맵 보완·정상 맵/이름/외형 보존·재실행·충돌/이력실패 원자성.
process.on('uncaughtException',e=>{console.error(e.stack);process.exit(1);});
import fs from 'node:fs';import assert from 'node:assert/strict';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const sql=fs.readFileSync('sql/089_no_monster_map_layouts.sql','utf8'),patches=JSON.parse(sql.split('$patches$')[1]);
assert.equal(patches.length,367);assert.ok(!patches.some(f=>[105040300,103000000,104000000,211000000,270030210,270030310].includes(f.id)),"이미 교정된 맵 제외");assert.ok(patches.some(f=>f.id===270030110));
const db=new PGlite();
try {
 await db.exec(`create table catalog_maps(id uuid primary key default gen_random_uuid(),source_id int unique,name text,name_source text,render jsonb,minimap jsonb,portals jsonb,spawns jsonb default '[]');
 create table catalog_changes(entity_type text,entity_id uuid,entity_name text,operation text,changes jsonb,release_label text);
 create table catalog_revision(singleton boolean,revision bigint,updated_at timestamptz);insert into catalog_revision values(true,1,now());`);
 const seed=async variant=>{
  for(const f of patches){const b=f.before[Math.min(variant,f.before.length-1)];await db.query(`insert into catalog_maps(source_id,name,name_source,render,minimap,portals)values($1,$2,'operator',$3,$4,$5) on conflict(source_id)do update set render=excluded.render,minimap=excluded.minimap,portals=excluded.portals`,[f.id,`운영자 이름 ${f.id}`,b.render==null?null:JSON.stringify(b.render),b.minimap==null?null:JSON.stringify(b.minimap),JSON.stringify(b.portals.map(p=>({...p,h:true})))]);}
 };
 await seed(0);await db.exec(`insert into catalog_maps(source_id,name,render,minimap,portals)values(999999998,'정상맵','{"v":"gms/92","ox":1,"oy":2,"w":300,"h":400}',null,'[]')`);
 const read=async()=> (await db.query('select source_id,name,name_source,render,minimap,portals,spawns from catalog_maps order by source_id')).rows;
 const before=await read();await db.exec('alter table catalog_changes add constraint reject_history check(false) not valid');
 await assert.rejects(db.exec(sql),e=>e.code==='23514'&&e.constraint==='reject_history');assert.deepEqual(await read(),before);assert.equal((await db.query('select revision from catalog_revision')).rows[0].revision,1);await db.exec('alter table catalog_changes drop constraint reject_history');
 for(const variant of [0,1]){
  await seed(variant);await db.exec(sql);const after=await read();
  assert.deepEqual(after.find(r=>r.source_id===999999998),before.find(r=>r.source_id===999999998));
  for(const f of patches){const row=after.find(r=>r.source_id===f.id),b=f.before[Math.min(variant,f.before.length-1)];assert.equal(row.name,`운영자 이름 ${f.id}`);assert.equal(row.name_source,'operator');assert.deepEqual(row.render,f.after.render);assert.deepEqual(row.minimap,f.after.minimap);assert.deepEqual(row.portals,f.after.portals.map(p=>b.portals.some(q=>q.n===p.n)?{...p,h:true}:p));assert.deepEqual(row.spawns,[]);}
  const count=(await db.query('select count(*)::int n from catalog_changes')).rows[0].n,rev=(await db.query('select revision from catalog_revision')).rows[0].revision;
  await db.exec(sql);assert.deepEqual(await read(),after);assert.equal((await db.query('select count(*)::int n from catalog_changes')).rows[0].n,count);assert.equal((await db.query('select revision from catalog_revision')).rows[0].revision,rev);
 }
 await assert.rejects(db.exec(`update catalog_maps set render='{"v":"vms/0.17/../x","w":1,"h":1,"ox":0,"oy":0}' where source_id=999999998`),e=>e.code==='23514');
 await db.exec(`update catalog_maps set render='{"v":"gms/92","w":99,"h":88,"ox":0,"oy":0}' where source_id=270030110`);const changed=await read();await assert.rejects(db.exec(sql),/좌표 자료가 예상과 다릅니다/);assert.deepEqual(await read(),changed);
 console.log('몬스터 없는 맵 SQL089: 367맵·원래/088적용상태·정상맵/이름/외형보존·소수버전·재실행·충돌/이력실패 원자성 통과');
}finally{await db.close();}
