// sql/129 검사(PGlite): 몬스터 필요 명중·레벨 참고 표 맞춤, 화난 프랑켄로이드 둘 → 하나, 정규화 재실행에도 유지, 재실행 무변경, 예상과 다르면 전체 롤백.
process.on("uncaughtException",error=>{console.error(error.stack);process.exit(1);});
import fs from 'node:fs';import assert from 'node:assert/strict';
const {PGlite}=await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db=new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema catalog_import_private;`);
const base=fs.readFileSync('sql/038_shared_game_catalog.sql','utf8');
await db.exec(base.slice(base.indexOf('create table if not exists public.catalog_monsters'),base.indexOf('-- 공용 도감은 비로그인')));
await db.exec(`alter table catalog_monsters drop constraint catalog_monsters_name_key;alter table catalog_monsters add column source_data jsonb not null default '{}';
create table catalog_changes(id bigint generated always as identity primary key,entity_type text,entity_id uuid,entity_name text,operation text,changes jsonb,release_label text,changed_at timestamptz default now());
create table if not exists catalog_monster_drops(id bigint generated always as identity primary key,monster_id uuid,item_id uuid,rate_percent numeric);
create table catalog_map_monsters(map_id uuid,monster_id uuid,max_count integer);
create table catalog_revision(singleton boolean,revision bigint,updated_at timestamptz);insert into catalog_revision values(true,1,now());
create table catalog_import_private.change_backups(change_id bigint,table_name text,old_row jsonb,new_row jsonb);
alter table catalog_monsters enable row level security;create policy catalog_read on catalog_monsters for select to anon,authenticated using(true);
grant select on catalog_monsters,catalog_items,catalog_monster_drops,catalog_revision to anon,authenticated;
create function public.can_review_catalog() returns boolean language sql stable as $$ select false $$;`);
const prior=fs.readFileSync('sql/049_catalog_source_scrub.sql','utf8');
await db.exec(prior.slice(prior.indexOf('create or replace function public.record_catalog_change()'),prior.indexOf('create or replace function public.import_catalog_batch')));
await db.exec(`create trigger catalog_change_log after insert or update or delete on catalog_monsters for each row execute function record_catalog_change()`);
await db.exec(fs.readFileSync('sql/052_monster_combat_details.sql','utf8'));
await db.exec(fs.readFileSync('sql/069_catalog_monster_edit.sql','utf8'));
await db.exec(fs.readFileSync('sql/070_catalog_monster_image_link.sql','utf8'));
await db.exec(fs.readFileSync('sql/071_catalog_monster_soft_delete.sql','utf8'));
const sql=fs.readFileSync('sql/129_monster_accuracy_page.sql','utf8');
const rows=JSON.parse(sql.slice(sql.indexOf("'[")+1,sql.indexOf("]';")+1));
assert.equal(rows.length,27);
// 2026-12-26 운영 공개 읽기 값(레벨·필요 명중)으로 원문 줄을 만든다.
const stats=(lv,acc)=>`STATS HP : 100 MP : 0 EXP : 10 물리 데미지 : 1 속도 : 0 ${lv}레벨 에서의 필요 명중 : ${acc} 메소 : 1`;
const add=(id,name,lv,acc,extra={})=>db.query(`insert into catalog_monsters(name,source,source_id,level,hp,exp,source_data)values($1,'collected',$2,$3,100,10,$4) returning id`,[name,id,lv,{stats_text:stats(lv,acc),...extra}]);
for(const r of rows) await add(r.id,r.name,r.level_before,r.acc_before);
await add('9300152','화난 프랑켄로이드',80,179.634);
await add('9300151','프랑켄로이드',77,179.634);
await add('9300139','프랑켄로이드',81,102.648);
await add('9101000','블루 머쉬맘',70,234.624);
// 관리자가 이미 고친 다른 전투 수치는 그대로 남아야 한다.
await db.query(`update catalog_monsters set source_data=source_data||'{"manual_edit":{"physical_attack":999}}' where source_id='8820003'`);
const keepId=(await db.query(`select id from catalog_monsters where source_id='9300140'`)).rows[0].id;
await db.query('insert into catalog_monster_drops(monster_id,item_id,rate_percent) values($1,gen_random_uuid(),1)',[keepId]);
const snap=async()=>(await db.query(`select source_id,name,level,required_accuracy::float8 acc,accuracy_reference_level ref,deleted_at is not null hidden,physical_attack::float8 pa from catalog_monsters order by source_id`)).rows;
const changes=async()=>(await db.query('select count(*)::int n from catalog_changes')).rows[0].n;
const rev=async()=>(await db.query('select revision::int r from catalog_revision')).rows[0].r;
const c0=await changes(),r0=await rev();
await db.exec(sql);
const by=Object.fromEntries((await snap()).map(r=>[r.source_id,r]));
for(const r of rows){assert.equal(by[r.id].level,r.level,r.name);assert.equal(by[r.id].acc,r.acc,r.name);assert.equal(by[r.id].ref,r.level,r.name+' 기준 레벨');}
assert.equal(by['9500148'].level,45);assert.equal(by['9500148'].acc,65.988,'이글루 터틀 회피 18');
assert.equal(by['9300140'].level,84);assert.equal(by['9300140'].acc,120.978,'화난 프랑켄로이드 회피 33');
assert.equal(by['8820003'].acc,183.3);assert.equal(by['8820003'].pa,999,'다른 관리자 수정값 유지');
assert.equal(by['9300152'].hidden,true,'중복 화난 프랑켄로이드 숨김');assert.equal(by['9300140'].hidden,false);
assert.equal(by['9300151'].hidden,true,'중복 프랑켄로이드 숨김');
assert.deepEqual([by['9300139'].hidden,by['9300139'].level,by['9300139'].acc,by['9101000'].acc],[false,81,102.648,234.624],'남길 프랑켄로이드·대상 밖 몬스터 그대로');
const reasons=(await db.query(`select source_id,deleted_reason from catalog_monsters where deleted_at is not null order by source_id`)).rows;
assert.deepEqual(reasons,[{source_id:'9300151',deleted_reason:'프랑켄로이드(9300139)와 같은 몬스터라 하나로 합침'},{source_id:'9300152',deleted_reason:'화난 프랑켄로이드(9300140)와 같은 몬스터라 하나로 합침'}]);
const changed=rows.filter(r=>r.level!==r.level_before||r.acc!==r.acc_before).length;
assert.equal(await changes(),c0+changed+2,'바뀐 몬스터마다 이력 1건 + 숨김 2건');
assert.ok(await rev()>r0);
// 정규화 트리거가 다시 돌아도(052 재실행 같은 원문 갱신) 표 값 유지
await db.query(`update catalog_monsters set source_data=source_data||'{"touch":1}'`);
const again=Object.fromEntries((await snap()).map(r=>[r.source_id,r]));
for(const r of rows){assert.equal(again[r.id].acc,r.acc,r.name+' 재정규화');assert.equal(again[r.id].ref,r.level);}
// 다시 실행: 아무것도 안 바뀜
const c1=await changes(),r1=await rev(),s1=await snap();
await db.exec(sql);
assert.equal(await changes(),c1);assert.equal(await rev(),r1);assert.deepEqual(await snap(),s1);
// 예상과 다르면 전체 되돌림
await db.query(`update catalog_monsters set required_accuracy=1,source_data=source_data#-'{manual_edit}'||jsonb_build_object('stats_text','55레벨 에서의 필요 명중 : 1') where source_id='5130101'`);
await db.query(`update catalog_monsters set level=30,source_data=source_data#-'{manual_edit}' where source_id='3230400'`);
const s2=await snap();
await assert.rejects(()=>db.exec(sql),/스톤골렘 필요 명중이 예상과 다릅니다/);
await db.exec('rollback');
assert.deepEqual(await snap(),s2,'멈추면 다른 몬스터도 안 바뀜');
// 숨길 몬스터에 드랍이 있으면 멈춤(값은 맞춰 둔 상태에서)
await db.query(`update catalog_monsters set required_accuracy=54.99,source_data=source_data#-'{manual_edit}'||jsonb_build_object('stats_text','55레벨 에서의 필요 명중 : 54.99') where source_id='5130101'`);
await db.query(`update catalog_monsters set deleted_at=null,deleted_reason=null where source_id='9300151'`);
await db.query(`insert into catalog_monster_drops(monster_id,item_id,rate_percent) select id,gen_random_uuid(),1 from catalog_monsters where source_id='9300151'`);
await assert.rejects(()=>db.exec(sql),/9300151 에 드랍이 있습니다/);
await db.exec('rollback');
assert.equal((await db.query(`select deleted_at from catalog_monsters where source_id='9300151'`)).rows[0].deleted_at,null,'드랍 있으면 숨기지 않음');
await db.close();
console.log('monster-accuracy-page(sql/129): 27마리 레벨·필요 명중·기준 레벨, 이글루 터틀 45/18, 화난 프랑켄로이드·프랑켄로이드 하나씩, 다른 관리자 수정값·대상 밖 몬스터 유지, 재정규화 유지, 재실행 무변경, 예상과 다르면 롤백 통과');
