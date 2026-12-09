// PGlite: 잘못 수집된 자기 연결 복구·반대편 도착점·재실행/충돌/실패 원자성.
import fs from 'node:fs';import assert from 'node:assert/strict';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');const db=new PGlite();const sql=fs.readFileSync('sql/095_verified_portal_links.sql','utf8'),fixes=JSON.parse(sql.split('$fixes$')[1]);
try{
 await db.exec(`create table catalog_maps(id uuid primary key default gen_random_uuid(),source_id int unique,name text,portals jsonb,render jsonb default '{"v":"gms/92"}',spawns jsonb default '[{"x":1,"y":2}]');create table catalog_changes(entity_type text,entity_id uuid,entity_name text,operation text,changes jsonb,release_label text);create table catalog_revision(singleton bool,revision int,updated_at timestamptz);insert into catalog_revision values(true,1,now());`);
 for(const f of fixes)await db.query('insert into catalog_maps(source_id,name,portals)values($1,$2,$3)',[f.id,f.name,JSON.stringify(f.before_portals.map(p=>({...p,h:true})))]);
 await db.exec(`insert into catalog_maps(source_id,name,portals)values(99999,'정상 내부 이동','[{"n":"internal","to":99999,"tp":"other"}]')`);
 const read=async()=> (await db.query('select * from catalog_maps order by source_id')).rows;
 const before=await read();await db.exec('alter table catalog_changes add constraint reject_history check(false) not valid');await assert.rejects(db.exec(sql),e=>e.code==='23514');assert.deepEqual(await read(),before);assert.equal((await db.query('select revision from catalog_revision')).rows[0].revision,1);await db.exec('alter table catalog_changes drop constraint reject_history');
 await db.exec(sql);const after=await read();assert.equal(fixes.length,16);assert.deepEqual(after.find(m=>m.source_id===99999),before.find(m=>m.source_id===99999));
 for(const f of fixes){const m=after.find(m=>m.source_id===f.id),b=before.find(m=>m.source_id===f.id);assert.deepEqual(m.render,b.render);assert.deepEqual(m.spawns,b.spawns);assert.equal(m.name,b.name);assert.deepEqual(m.portals,f.portals.map(p=>f.before_portals.some(q=>q.n===p.n)?{...p,h:true}:p));}
 const coast=after.find(m=>m.source_id===104000400);assert.equal(coast.portals.length,2);assert.equal(coast.portals.find(p=>p.n==='portal1').to,104010000);assert.equal(coast.portals.find(p=>p.n==='portal1').tp,'west00');assert.equal(after.find(m=>m.source_id===104010000).portals.find(p=>p.n==='west00').tp,'portal1');
 // 追加된 출구9개는 모두 실제 반대편 포탈과 연결됩니다.
 for(const f of fixes)for(const p of f.portals.filter(p=>!f.before_portals.some(q=>q.n===p.n))){const target=after.find(m=>m.source_id===p.to),back=target.portals.find(q=>q.n===p.tp);assert.ok(back);assert.equal(back.to,f.id);assert.equal(back.tp,p.n);}
 const count=(await db.query('select count(*)::int n from catalog_changes')).rows[0].n;await db.exec(sql);assert.deepEqual(await read(),after);assert.equal((await db.query('select count(*)::int n from catalog_changes')).rows[0].n,count);assert.equal((await db.query('select revision from catalog_revision')).rows[0].revision,2);
 await db.exec(`update catalog_maps set portals=jsonb_set(portals,'{0,x}','99999') where source_id=800020101`);const changed=await read();await assert.rejects(db.exec(sql),/예상 자료와 다릅니다/);assert.deepEqual(await read(),changed);
 console.log('SQL095: 16맵·누락9출구/왕복도착점·외형/그림/몬스터/정상내부이동 보존·재실행·충돌/이력실패 원자성 통과');
}finally{await db.close();}
