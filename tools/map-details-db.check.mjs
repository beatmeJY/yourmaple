// PGlite: 실제 미니맵·포탈 보완 자료, 재실행·외형 보존·변경 원문 감지·원자성.
import fs from 'node:fs';import assert from 'node:assert/strict';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const sql=fs.readFileSync('sql/088_map_minimap_portal_repairs.sql','utf8'),fixes=JSON.parse(sql.split('$fixes$')[1]);
const db=new PGlite();
try {
 await db.exec(`create table catalog_maps(id uuid primary key default gen_random_uuid(),source_id int unique,name text,minimap jsonb,portals jsonb,render jsonb);
 create table catalog_changes(entity_type text,entity_id uuid,entity_name text,operation text,changes jsonb,release_label text);
 create table catalog_revision(singleton boolean,revision bigint,updated_at timestamptz);insert into catalog_revision values(true,1,now());`);
 for(const f of fixes)await db.query('insert into catalog_maps(source_id,name,minimap,portals,render)values($1,$2,$3,$4,$5)',[f.id,String(f.id),f.before_minimap==null?null:JSON.stringify(f.before_minimap),JSON.stringify(f.before_portals.map(p=>({...p,h:true}))),JSON.stringify(f.before_render??{v:'gms/92'})]);
 const read=async()=> (await db.query('select source_id,minimap,portals,render from catalog_maps order by source_id')).rows;
 const baseline=await read();
 await db.exec('alter table catalog_changes add constraint reject_history check(false) not valid');
 await assert.rejects(db.exec(sql),e=>e.code==='23514');assert.deepEqual(await read(),baseline);assert.equal((await db.query('select revision from catalog_revision')).rows[0].revision,1);
 await db.exec('alter table catalog_changes drop constraint reject_history');
 await db.exec(sql);const after=await read();
 for(const f of fixes){const row=after.find(r=>r.source_id===f.id);assert.deepEqual(row.minimap,f.minimap??f.before_minimap??null);assert.deepEqual(row.render,f.render??{v:'gms/92'});
 const expected=f.portals.map(p=>f.before_portals.some(q=>q.n===p.n)?{...p,h:true}:p);assert.deepEqual(row.portals,expected);}
 const sleepy=after.find(r=>r.source_id===105040300);assert.equal(sleepy.minimap.w,3144);assert.deepEqual(sleepy.render,{v:"gms/92",ox:-461,oy:-834,w:3073,h:1435});assert.equal(sleepy.portals.length,4);
 const rest3=after.find(r=>r.source_id===270030310);assert.deepEqual(rest3.render,{v:'gms/92',ox:-515,oy:-422,w:1201,h:761});
 const rest=after.find(r=>r.source_id===270030210);assert.deepEqual(rest.render,{v:'gms/92',ox:-518,oy:-421,w:1204,h:760});assert.deepEqual(rest.portals.map(p=>p.to),[270030200,270030300]);
 for(const p of rest.portals){const reverse=after.find(r=>r.source_id===p.to).portals.find(q=>q.n===p.tp);assert.equal(reverse.to,270030210);assert.equal(reverse.tp,p.n);}
 const count=(await db.query('select count(*)::int n from catalog_changes')).rows[0].n;await db.exec(sql);assert.deepEqual(await read(),after);assert.equal((await db.query('select count(*)::int n from catalog_changes')).rows[0].n,count);
 await db.exec("update catalog_maps set portals=jsonb_set(portals,'{0,x}','99999') where source_id=105040300");const changed=await read();await assert.rejects(db.exec(sql),/포탈이 예상 자료와 다릅니다/);assert.deepEqual(await read(),changed);
 console.log(`맵 상세 SQL088: ${fixes.length}맵·슬리피우드/쉼터2 양방향 연결·외형 보존·재실행·변경자료 거절·원자성 통과`);
} finally {await db.close();}
