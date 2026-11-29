// PGlite: 교정 범위·재실행·변경 이력·다른 교정값 보존.
import fs from 'node:fs';import assert from 'node:assert/strict';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');const db=new PGlite();
await db.exec(`create table catalog_maps(id uuid primary key default gen_random_uuid(),source_id int unique,name text,render jsonb,portals jsonb);
create table catalog_changes(entity_type text,entity_id uuid,entity_name text,operation text,changes jsonb,release_label text);
create table catalog_revision(singleton boolean,revision bigint,updated_at timestamptz);insert into catalog_revision values(true,1,now());`);
const rows=[
[220060400,-2241,-416,3003,409,[{n:'portal2',to:220080000,tp:'',x:586,y:-14},{n:'portal1',to:220060300,tp:'under00',x:-1996,y:-11}]],
[220070400,-2206,-550,3003,663,[]],
[220080000,-2341,-634,4151,422,[{n:'st00',to:220060300,tp:'',x:-2122,y:-323,t:1,v:true},{n:'in00',to:220080001,x:-293,y:-535,t:8,v:true}]],
[123,-10,-20,300,400,[]]];
for(const [id,ox,oy,w,h,p] of rows)await db.query('insert into catalog_maps(source_id,name,render,portals)values($1,$2,$3,$4)',[id,String(id),JSON.stringify({v:'gms/92',ox,oy,w,h}),JSON.stringify(p)]);
const sql=fs.readFileSync('sql/084_map_geometry_portal_corrections.sql','utf8');await db.exec(sql);
const read=async id=>(await db.query('select render,portals from catalog_maps where source_id=$1',[id])).rows[0];
assert.equal((await read(220060400)).render.oy,-302);assert.equal((await read(220070400)).render.oy,-556);assert.equal((await read(220080000)).render.oy,-631);
const clock=await read(220080000);assert.deepEqual(clock.portals[0],{n:'st00',to:220060400,tp:'portal2',x:-2107,y:-335,t:1,v:true});assert.equal(clock.portals[1].to,220080001);
assert.equal((await read(220060400)).portals[0].tp,'st00');assert.equal((await read(123)).render.oy,-20);
assert.equal((await db.query('select count(*)::int n from catalog_changes')).rows[0].n,3);
await db.exec(sql);assert.equal((await db.query('select count(*)::int n from catalog_changes')).rows[0].n,3);assert.equal((await db.query('select revision from catalog_revision')).rows[0].revision,2);
await db.exec(`update catalog_maps set render=render||'{"oy":-999}'::jsonb where source_id=220060400`);await db.exec(sql);assert.equal((await read(220060400)).render.oy,-999);
// SQL Editor/자동 커밋에서 DO 한 구문만 실행해도 원자적으로 끝난다.
const block=sql.slice(sql.indexOf('do $map084$'),sql.indexOf('$map084$;',sql.indexOf('do $map084$')+12)+10);
await db.exec(`update catalog_maps set render=render||'{"ox":-2341,"oy":-634}'::jsonb where source_id=220080000`);
const before=await read(220080000), revision=(await db.query('select revision from catalog_revision')).rows[0].revision;
await db.exec('alter table catalog_changes add constraint test_history_failure check(false) not valid');
await assert.rejects(db.exec(block),e=>e.code==='23514');
assert.deepEqual(await read(220080000),before,'이력 기록이 실패하면 원점 교정도 취소');
assert.equal((await db.query('select revision from catalog_revision')).rows[0].revision,revision);
await db.exec('alter table catalog_changes drop constraint test_history_failure');
await db.exec(block);assert.equal((await read(220080000)).render.oy,-631);
// 이전 버전의 임시 표는 자동 커밋에서 곧바로 없어져 같은 42P01을 재현한다.
await db.exec('create temporary table ym_map084_before on commit drop as select * from catalog_maps');
await assert.rejects(db.exec('select * from ym_map084_before'),e=>e.code==='42P01');
const typeSql=fs.readFileSync('sql/085_clocktower_portal_type.sql','utf8');
await db.exec(typeSql);
const afterType=await read(220080000);assert.equal(afterType.portals[0].t,2);assert.equal(afterType.portals[0].v,true);assert.equal(afterType.portals[1].t,8);
const typeHistory=(await db.query('select count(*)::int n from catalog_changes')).rows[0].n;
await db.exec(typeSql);assert.equal((await db.query('select count(*)::int n from catalog_changes')).rows[0].n,typeHistory);
await db.exec(`update catalog_maps set portals=jsonb_set(portals,'{0,t}','7') where source_id=220080000`);await db.exec(typeSql);assert.equal((await read(220080000)).portals[0].t,7,'다른 교정은 덮지 않음');
await db.close();console.log('맵 교정 SQL084/085: 기준점/목적지/복귀포탈/무관값 보존/재실행/이력/자동커밋/중간오류 원자성 통과');
