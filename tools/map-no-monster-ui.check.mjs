// Playwright: 교정한 몬스터 없는 맵만 PC·모바일에서 검사한다. 실물 표본은 환경변수 폴더로 제공한다.
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(new URL('..',import.meta.url).pathname),sql=await fs.readFile('sql/089_no_monster_map_layouts.sql','utf8'),patches=JSON.parse(sql.split('$patches$')[1]).filter(f=>!process.env.MAP_TEST_IDS||process.env.MAP_TEST_IDS.split(',').map(Number).includes(f.id)),byId=new Map(patches.map(f=>[f.id,f.after]));
assert.ok(patches.length>0,'검사할 맵이 있어야 합니다');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN});
const svg=(w,h)=>`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#2c3548"/></svg>`;
try {
 const context=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce'});context.setDefaultTimeout(20000);
 await context.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.hostname==='maplestory.io'){
   const match=/\/map\/(\d+)\/(render|minimap)/.exec(u.pathname);
   if(match){const mid=Number(match[1]),data=byId.get(mid),frame=(match[2]==='render'?data?.render:data?.minimap)??{w:1600,h:900};
    if(match[2]==='render'&&process.env.MAP_NO_MONSTER_REAL){try{return r.fulfill({contentType:'image/png',body:await fs.readFile(path.join(process.env.MAP_NO_MONSTER_REAL,`${mid}.png`))});}catch{}}
    return r.fulfill({contentType:'image/svg+xml',body:svg(frame.w,frame.h)});
   }
   return r.abort();
  }
  if(u.origin!=='http://127.0.0.1:5517')return r.abort();
  let file=path.join(root,decodeURIComponent(u.pathname));try{if((await fs.stat(file)).isDirectory())file=path.join(file,'index.html');await fs.access(file);}catch{file=path.join(root,'index.html');}
  return r.fulfill({body:await fs.readFile(file),contentType:file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.png')?'image/png':'text/html'});
 });
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:5517/?mock=reset');await page.goto('http://127.0.0.1:5517/maps/100010000/');await page.locator('[data-stage]').waitFor();
 await page.evaluate(patches=>{
  const db=JSON.parse(localStorage.getItem('ym-mock-db')),now=new Date().toISOString();
  const add=sid=>{let m=db.catalog_maps.find(x=>x.source_id===sid);if(!m){m={id:`test-map-${sid}`,source_id:sid,name:sid===270030110?'망각 속 쉼터1':`검증 맵 ${sid}`,street_name:'검증 지역',updated_at:now,name_source:'collected',render:{v:'gms/92'},minimap:null,portals:[],spawns:[]};db.catalog_maps.push(m);}return m;};
  for(const f of patches){Object.assign(add(f.id),f.after);for(const p of f.after.portals)add(p.to);}
  localStorage.setItem('ym-mock-db',JSON.stringify(db));
 },patches);
 let count=0;
 for(const width of [1280,375]){
  await page.setViewportSize({width,height:900});
  for(const f of patches){
   await page.goto(`http://127.0.0.1:5517/maps/${f.id}/?mock=guest&dev=0`);
   await page.waitForFunction(()=>{const stage=document.querySelector('.map-stage.is-full');return stage?.querySelector('img')?.complete&&stage.clientWidth>0&&[...stage.querySelectorAll('.map-portal')].every(p=>p.style.width);});
   const shown=f.after.portals.filter(p=>!p.u);
   assert.equal(await page.locator('[data-map-picture-notice]').count(),0,`${f.id} 전체맵 대체 없어야 함`);
   assert.equal(await page.locator('.map-portal').count(),shown.length);
   for(const p of shown){const pos=await page.locator(`[data-portal-name="${p.n}"]`).evaluate(el=>({x:parseFloat(el.style.left),y:parseFloat(el.style.top)}));assert.ok(Math.abs(pos.x-(p.x-f.after.render.ox)/f.after.render.w*100)<.01);assert.ok(Math.abs(pos.y-(p.y-f.after.render.oy)/f.after.render.h*100)<.01);}
   for(const p of f.after.portals.filter(p=>p.u)){assert.equal(await page.locator(`[data-portal-name="${p.n}"]`).count(),0);assert.ok((await page.locator('.map-exits').innerText()).includes(p.u==='outside'?'지도 밖 포탈':'위치 확인 중'));}
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${f.id} 가로 넘침`);
   if(f.id===270030110&&width===1280)await page.locator('.map-stage-wrap').screenshot({path:'/tmp/ym-no-monster-rest1.png'});
   count++;if(count%30===0)console.log(`몬스터 없는 맵 UI ${count}/${patches.length*2}`);
  }
 }
 assert.deepEqual(errors,[]);console.log(`몬스터 없는 맵 UI: ${patches.length}곳 PC1280/375 전체맵·포탈/미확인위치·소수버전·넘침 없음 통과`);
 await context.close();
}finally{await browser.close();}
