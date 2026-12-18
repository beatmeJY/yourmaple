// 퀘스트 404 재발 방지: 상세 파일·robots·canonical·사이트맵·비공개 화면 제외를 함께 확인한다.
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
const out=mkdtempSync(join(tmpdir(),'ym-quest-seo-'));
try {
  for(const name of ['tools','js']) cpSync(name,join(out,name),{recursive:true});
  for(const name of ['index.html','sitemap.xml']) cpSync(name,join(out,name));
  let run=spawnSync('python3',['tools/build_feature_pages.py',out],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);
  const publicPaths=['quests','npcs','maps','potions','meso-point','maker-craft','maker-enchant','events','dojo','monsters','items'];
  for(const path of publicPaths){
    const html=readFileSync(join(out,path,'index.html'),'utf8');
    assert.doesNotMatch(html,/noindex/);
    assert.ok(html.includes(`rel="canonical" href="https://yourmaple.kr/${path}/"`),path);
    assert.ok(readFileSync(join(out,'sitemap.xml'),'utf8').includes(`https://yourmaple.kr/${path}/</loc>`));
  }
  for(const path of ['characters','notes','quest-review','money-quest-admin','enhance']) assert.match(readFileSync(join(out,path,'index.html'),'utf8'),/noindex/);
  assert.match(readFileSync(join(out,'404.html'),'utf8'),/noindex/);
  const fixture={monsters:[{id:'m',source_id:'100100',name:'달팽이'}],items:[{id:'i',source_id:'1',name:'아이템'}],drops:[],quests:[{source_id:21010,name:'<퀘스트>&',min_level:10,reward_exp:100,reward_meso:200,start_npc:{id:100,n:'NPC'},conditions:[{n:'<조건>',c:3}],reward_method:'random',reward_items:[{n:'보상',c:1}],next_quests:[999]}],npcs:[{source_id:100,name:'NPC'}]};
  const file=join(out,'fixture.json');writeFileSync(file,JSON.stringify(fixture));
  run=spawnSync('python3',['tools/build_catalog_pages.py',out,'--fixture',file],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);
  const html=readFileSync(join(out,'quests/21010/index.html'),'utf8');
  assert.doesNotMatch(html,/noindex|<퀘스트>|\/quests\/999\//);
  assert.match(html,/&lt;퀘스트&gt;&amp;/);assert.match(html,/&lt;조건&gt; × 3/);assert.match(html,/무작위/);
  assert.match(html,/href="https:\/\/yourmaple.kr\/quests\/21010\/"/);
  assert.match(html,/href="\/npcs\/100\/"/);
  assert.match(readFileSync(join(out,'npcs/100/index.html'),'utf8'),/href="\/quests\/21010\/"/);
  assert.match(readFileSync(join(out,'quests/index.html'),'utf8'),/href="\/quests\/21010\/"/);
  assert.match(readFileSync(join(out,'sitemap.xml'),'utf8'),/https:\/\/yourmaple.kr\/quests\/21010\/</);
  console.log('공개 소개·퀘스트/NPC 상세·사이트맵·개인/관리자 noindex 검사 통과');
} finally {rmSync(out,{recursive:true,force:true});}
