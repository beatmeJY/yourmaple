// Playwright: 실제 보완 자료로 마을 검색·슬리피우드 미니맵 대체·쉼터 포탈 왕복을 확인한다.
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(new URL('..',import.meta.url).pathname);
const sql=await fs.readFile('sql/088_map_minimap_portal_repairs.sql','utf8'),fixes=JSON.parse(sql.split('$fixes$')[1]);
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN});
const svg=(w,h)=>`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#234"/></svg>`;
try {
 const context=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce'});
 await context.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.hostname==='maplestory.io'){
   const match=/\/map\/(\d+)\/(minimap|render)/.exec(u.pathname);
   if(match){const mid=Number(match[1]),f=fixes.find(x=>x.id===mid);const m=f?.minimap??{w:1600,h:900};if(match[2]==='render'&&process.env.MAP_REAL_MAPS&&f?.render)return r.fulfill({contentType:'image/png',body:await fs.readFile(path.join(process.env.MAP_REAL_MAPS,`${mid}.png`))});if(mid===105040300&&match[2]==='render'&&process.env.MAP_REAL_RENDER)return r.fulfill({contentType:'image/png',body:await fs.readFile(process.env.MAP_REAL_RENDER)});const full=match[2]==='render'?(f?.render??(mid===105040300?{w:3073,h:1435}:m)):m;return r.fulfill({contentType:'image/svg+xml',body:svg(full.w,full.h)});}
   return r.abort();
  }
  if(u.origin!=='http://127.0.0.1:5514')return r.abort();
  let file=path.join(root,decodeURIComponent(u.pathname));
  try{if((await fs.stat(file)).isDirectory())file=path.join(file,'index.html');await fs.access(file);}catch{file=path.join(root,'index.html');}
  return r.fulfill({body:await fs.readFile(file),contentType:file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.png')?'image/png':file.endsWith('.svg')?'image/svg+xml':'text/html'});
 });
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
 await page.goto('http://127.0.0.1:5514/?mock=reset');await page.waitForFunction(()=>localStorage.getItem('ym-mock-db'));
 await page.goto('http://127.0.0.1:5514/maps/100010000/');await page.locator('[data-stage]').waitFor();
 const mapIcon=page.locator('.nav img[src="img/map-sleepywood-hotel.png"]');await mapIcon.evaluate(img=>img.decode());assert.equal(await mapIcon.evaluate(img=>img.naturalWidth),804);await mapIcon.screenshot({path:"/tmp/ym-map-menu-icon.png"});
 await page.evaluate(fixes=>{
  const db=JSON.parse(localStorage.getItem('ym-mock-db'));const now=new Date().toISOString();
  const add=(sid,name)=>{if(!db.catalog_maps.some(m=>m.source_id===sid))db.catalog_maps.push({id:`map-${sid}`,source_id:sid,name,street_name:'검증 지역',name_source:'collected',updated_at:now,portals:[],spawns:[],render:{v:'gms/92'},minimap:null});};
  for(const f of fixes){add(f.id,f.id===105040300?'슬리피우드':f.id===270030210?'망각 속 쉼터2':`검증 맵 ${f.id}`);for(const p of f.portals)add(p.to,`연결 맵 ${p.to}`);}
  for(const f of fixes){const m=db.catalog_maps.find(x=>x.source_id===f.id);Object.assign(m,{portals:f.before_portals,minimap:f.before_minimap});}
  db.catalog_maps.find(m=>m.source_id===105040300).render={v:'gms/92',ox:-446,oy:-830,w:2983,h:1435};
  localStorage.setItem('ym-mock-db',JSON.stringify(db));
 },fixes);
 // 보완 전 좌표 기준이 다르면 실제 전체 그림은 유지하되 틀린 위치만 숨긴다.
 await page.goto('http://127.0.0.1:5514/maps/105040300/?mock=guest');
 await page.waitForFunction(()=>document.querySelector('[data-map-picture-notice]')?.textContent.includes('전체 맵은 표시'));
 assert.equal(await page.locator('.map-stage-layer').count(),0);
 await page.evaluate(fixes=>{const db=JSON.parse(localStorage.getItem('ym-mock-db'));for(const f of fixes){const m=db.catalog_maps.find(x=>x.source_id===f.id);m.portals=f.portals;m.minimap=f.minimap;if(f.render)m.render=f.render;}localStorage.setItem('ym-mock-db',JSON.stringify(db));},fixes);
 for(const width of [1280,375]){
  await page.setViewportSize({width,height:900});await page.reload();
  assert.equal(await page.locator('[data-map-picture-notice]').count(),0);
  await page.waitForFunction(()=>document.querySelector('.map-stage.is-full .map-portal')?.style.width);
  assert.equal(await page.locator('.map-stage-layer .map-portal').count(),4);
  const f=fixes.find(x=>x.id===105040300);
  for(const p of f.portals){const el=page.locator(`[data-portal-name="${p.n}"]`);assert.ok(Math.abs(await el.evaluate(e=>parseFloat(e.style.left))-(p.x-f.render.ox)/f.render.w*100)<.01);}
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 }
 await page.setViewportSize({width:1280,height:900});await page.locator('.map-stage-wrap').screenshot({path:'/tmp/ym-sleepywood-full-repaired.png'});
 await page.locator('.map-exits [data-portal="0"]').click();await page.waitForURL('**/maps/105040000/**');
 for(const mid of [103000000,104000000,211000000]){
  const f=fixes.find(x=>x.id===mid);
  for(const width of [1280,375]){
   await page.setViewportSize({width,height:900});await page.goto(`http://127.0.0.1:5514/maps/${mid}/?mock=guest`);
   await page.waitForFunction(()=>document.querySelector('.map-stage.is-full > img')?.complete&&document.querySelector('.map-portal')?.style.width);
   await page.waitForFunction(()=>[...document.querySelectorAll('.map-portal img')].every(img=>img.complete&&img.naturalWidth>0));
   assert.equal(await page.locator('[data-map-picture-notice]').count(),0);
   assert.equal(await page.locator('.map-stage-layer .map-portal').count(),f.portals.length);
   for(const p of f.portals){const el=page.locator(`[data-portal-name="${p.n}"]`);const pos=await el.evaluate(e=>({x:parseFloat(e.style.left),y:parseFloat(e.style.top)}));assert.ok(Math.abs(pos.x-(p.x-f.render.ox)/f.render.w*100)<.01);assert.ok(Math.abs(pos.y-(p.y-f.render.oy)/f.render.h*100)<.01);}
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   if(width===1280)await page.locator(".map-stage-wrap").screenshot({path:`/tmp/ym-full-map-${mid}.png`});
  }
 }

 for(const mid of [270030210,270030310]){
  const f=fixes.find(x=>x.id===mid);
  for(const width of [1280,375]){
   await page.setViewportSize({width,height:900});await page.goto(`http://127.0.0.1:5514/maps/${mid}/?mock=guest`);
   await page.waitForFunction(()=>document.querySelector('.map-stage.is-full > img')?.complete&&[...document.querySelectorAll('.map-portal img')].every(i=>i.complete&&i.naturalWidth>0));
   assert.equal(await page.locator('.map-stage.is-full').count(),1);assert.equal(await page.locator('[data-map-picture-notice]').count(),0);
   assert.equal(await page.locator('.map-portal').count(),2);
   for(const p of f.portals){const el=page.locator(`[data-portal-name="${p.n}"]`);const pos=await el.evaluate(e=>({x:parseFloat(e.style.left),y:parseFloat(e.style.top)}));assert.ok(Math.abs(pos.x-(p.x-f.render.ox)/f.render.w*100)<.01);assert.ok(Math.abs(pos.y-(p.y-f.render.oy)/f.render.h*100)<.01);}
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   if(width===1280)await page.locator('.map-stage-wrap').screenshot({path:`/tmp/ym-rest-full-${mid}.png`});
  }
 }

 await page.goto('http://127.0.0.1:5514/maps/270030210/?mock=guest');await page.locator('.map-portal').first().waitFor();
 assert.equal(await page.locator('.map-portal').count(),2);assert.equal(await page.locator('.map-stage.is-plain').count(),0);
 await page.locator('.map-exits [data-portal="1"]').click();await page.waitForURL('**/maps/270030300/**');
 await page.getByText('진행 조건 포탈',{exact:false}).first().waitFor();
 await page.locator('.map-exits [data-portal="0"]').click();await page.waitForURL('**/maps/270030210/**');
 await page.goto('http://127.0.0.1:5514/maps/?mock=guest&q=슬리피우드');await page.getByRole('heading',{name:'슬리피우드',exact:true}).waitFor();
 assert.equal(await page.locator('.map-card').count(),1);assert.ok((await page.locator('.map-card').innerText()).includes('몬스터 없음'));
 assert.deepEqual(errors,[]);console.log('마을 UI: 보완 전 오류 재현·PC1280/375 문제마을4·쉼터2/3 실제 전체맵/포탈·쉼터2 양방향 이동·몬스터 없는 마을 검색 통과');
 await context.close();
} finally {await browser.close();}
