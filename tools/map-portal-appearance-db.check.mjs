// PGlite: 외형 보완은 연결/좌표/동작과 기존 외형을 바꾸지 않고 원자적으로 적용한다.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const sql=fs.readFileSync('sql/086_map_portal_appearance.sql','utf8');
const hints=JSON.parse(sql.split('$hints$')[1]);
assert.ok(hints.length>500);assert.ok(hints.some(p=>p.h));assert.ok(hints.some(p=>!p.h));
const db=new PGlite();
try {
 await db.exec(`create table catalog_maps(id uuid primary key default gen_random_uuid(),source_id int unique,name text,portals jsonb);
 create table catalog_changes(entity_type text,entity_id uuid,entity_name text,operation text,changes jsonb,release_label text);
 create table catalog_revision(singleton boolean,revision bigint,updated_at timestamptz);insert into catalog_revision values(true,1,now());`);
 const maps=new Map();
 for(const {m,...p} of hints){if(!maps.has(m))maps.set(m,[]);const {h,...rest}=p;maps.get(m).push({...rest,t:1,v:true,tp:'preserved'});}
 const [mid,portals]=maps.entries().next().value;
 // 세 가지 예외: 기존 외형, 원문과 달라진 좌표, 힌트에 없는 포탈.
 portals[0].h=!hints[0].h;
 if(portals.length===1)portals.push({...portals[0],n:'unmatched',x:-999});
 else portals[1].x=-999;
 portals.push({n:'unrelated',to:999,x:1,y:2,t:10,v:true});
 for(const [m,p] of maps)await db.query('insert into catalog_maps(source_id,name,portals)values($1,$2,$3)',[m,String(m),JSON.stringify(p)]);
 const read=async()=> (await db.query('select source_id,portals from catalog_maps order by source_id')).rows;
 const before=await read();
 // 이력 실패 시 외형/버전 갱신까지 롤백한다.
 await db.exec('alter table catalog_changes add constraint reject_history check(false) not valid');
 await assert.rejects(db.exec(sql),e=>e.code==='23514');assert.deepEqual(await read(),before);
 assert.equal((await db.query('select revision from catalog_revision')).rows[0].revision,1);
 await db.exec('alter table catalog_changes drop constraint reject_history');
 await db.exec(sql);
 const after=await read();let applied=0;
 for(let i=0;i<after.length;i++)for(let j=0;j<after[i].portals.length;j++){
  const a=after[i].portals[j],b=before[i].portals[j],{h,...rest}=a,{h:oldH,...oldRest}=b;
  assert.deepEqual(rest,oldRest,'외형 이외의 연결·좌표·종류 보존');
  const hint=hints.find(p=>p.m===after[i].source_id&&p.n===b.n&&p.to===b.to&&p.x===b.x&&p.y===b.y);
  assert.equal(h,typeof oldH==='boolean'?oldH:hint?.h);
  if(typeof oldH!=='boolean'&&hint)applied++;
 }
 assert.ok(applied>500);
 const history=(await db.query('select count(*)::int n from catalog_changes')).rows[0].n;
 const revision=(await db.query('select revision from catalog_revision')).rows[0].revision;
 await db.exec(sql);assert.deepEqual(await read(),after);assert.equal((await db.query('select count(*)::int n from catalog_changes')).rows[0].n,history);assert.equal((await db.query('select revision from catalog_revision')).rows[0].revision,revision);
 console.log(`포탈 외형 SQL086: 힌트${hints.length}개·재실행·기존 외형/변경 좌표/연결 보존·이력실패 롤백 통과`);
} finally {await db.close();}
