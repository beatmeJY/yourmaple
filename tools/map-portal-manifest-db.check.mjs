// PGlite: 원본 누락·입구별 도착점·추정 강조 제거·모든 다른 필드 보존·원자성.
import fs from 'node:fs';import assert from 'node:assert/strict';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');const db=new PGlite();const sql=fs.readFileSync('sql/096_portal_manifest_arrivals.sql','utf8'),fixes=JSON.parse(sql.split('$fixes$')[1]),refs=JSON.parse(sql.split('$refs$')[1]);
try{
 await db.exec(`create table catalog_maps(id uuid primary key default gen_random_uuid(),source_id int unique,name text,portals jsonb,render jsonb,spawns jsonb default '[{"x":1,"y":2}]');create table catalog_changes(entity_type text,entity_id uuid,entity_name text,operation text,changes jsonb,release_label text);create table catalog_revision(singleton bool,revision int,updated_at timestamptz);insert into catalog_revision values(true,1,now());`);
 for(const f of fixes)await db.query('insert into catalog_maps(source_id,name,portals,render)values($1,$2,$3,$4)',[f.id,f.name,JSON.stringify(f.before_portals.map(p=>({...p,h:true}))),JSON.stringify(f.before_render??{keep:true})]);
 for(const r of refs)if(!fixes.some(f=>f.id===r.id))await db.query('insert into catalog_maps(source_id,name,portals,render)values($1,$2,$3,$4)',[r.id,'참조 맵',JSON.stringify(r.names.map(n=>({n,to:99999,tp:''}))),JSON.stringify({keep:true})]);
 await db.exec(`insert into catalog_maps(source_id,name,portals,render)values(99999,'정상 내부 이동','[{"n":"internal","to":99999,"tp":"other"}]','{"keep":true}')`);
 const read=async()=>(await db.query('select * from catalog_maps order by source_id')).rows;
 const before=await read();await db.exec('alter table catalog_changes add constraint reject_history check(false) not valid');await assert.rejects(db.exec(sql),e=>e.code==='23514');assert.deepEqual(await read(),before);await db.exec('alter table catalog_changes drop constraint reject_history');
 await db.exec(sql);const after=await read();let added=0,cleared=0;
 for(const f of fixes){const m=after.find(m=>m.source_id===f.id),b=before.find(m=>m.source_id===f.id);assert.equal(m.name,b.name);assert.deepEqual(m.spawns,b.spawns);assert.deepEqual(m.render,f.render??b.render);assert.deepEqual(m.portals,f.portals.map(p=>f.before_portals.some(q=>q.n===p.n)?{...p,h:true}:p));
  for(const p of m.portals){const old=b.portals.find(q=>q.n===p.n);if(!old){added++;continue;}const {tp,...rest}=p,{tp:oldTp,...oldRest}=old;assert.deepEqual(rest,oldRest,'기존 목적지/좌표/종류/외형 보존');if(oldTp&&!tp)cleared++;}
 }
 assert.equal(added,45);assert.equal(cleared,200);assert.deepEqual(after.find(m=>m.source_id===99999),before.find(m=>m.source_id===99999));
 const forest=after.find(m=>m.source_id===100040000);assert.equal(forest.portals.length,9);assert.equal(forest.portals.find(p=>p.n==='east00').to,100040100);assert.equal(forest.portals.find(p=>p.n==='portal3').tp,'out01');assert.equal(forest.portals.find(p=>p.n==='portal5').tp,'out01');assert.equal(forest.portals.find(p=>p.n==='portal7').tp,'out00');assert.equal(after.find(m=>m.source_id===100040003).portals[0].tp,'portal2');
 const count=(await db.query('select count(*)::int n from catalog_changes')).rows[0].n;await db.exec(sql);assert.deepEqual(await read(),after);assert.equal((await db.query('select count(*)::int n from catalog_changes')).rows[0].n,count);assert.equal((await db.query('select revision from catalog_revision')).rows[0].revision,2);
 const final=fixes.at(-1);await db.query('update catalog_maps set portals=portals||$1::jsonb where source_id=$2',[JSON.stringify([{n:'operator',to:99999,tp:''}]),final.id]);const changed=await read();await assert.rejects(db.exec(sql),/예상 자료와 다릅니다/);assert.deepEqual(await read(),changed);
 await db.query('update catalog_maps set portals=$1 where source_id=$2',[JSON.stringify(after.find(m=>m.source_id===final.id).portals),final.id]);const ref=refs.find(r=>!fixes.some(f=>f.id===r.id));await db.query("update catalog_maps set portals='[]' where source_id=$1",[ref.id]);const missing=await read();await assert.rejects(db.exec(sql),/도착 포탈/);assert.deepEqual(await read(),missing);
 console.log('SQL096: 278맵·누락45/추정200제거·엘리니아 입구별 도착점·기존값보존·재실행·이력실패/충돌/목적지검증 원자성 통과');
}finally{await db.close();}
