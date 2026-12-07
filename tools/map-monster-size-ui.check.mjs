// 로컬 Playwright: 서로 다른 원본 크기의 시험 이미지로 맵 배율·늦은 로딩·대체 그림을 검증한다.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root=path.resolve(new URL('..',import.meta.url).pathname);
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN});
const svg=(w,h)=>`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><ellipse cx="${w/2}" cy="${h/2}" rx="${w/2}" ry="${h/2}" fill="green"/></svg>`;
async function verify() {
try {
 const context=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce'});
 let delayResolve, imageRequestedResolve;
 const delayed=new Promise(r=>delayResolve=r), requested=new Promise(r=>imageRequestedResolve=r);
 let delayImages=false, pictureMode="normal";
 await context.route('**/*',async r=>{
  const url=new URL(r.request().url());
  if(url.hostname==='maplestory.io'){
   const match=/\/mob\/(\d+)\/render\/(\w+)/.exec(url.pathname);
   if(match){
    if(delayImages){imageRequestedResolve();await delayed;}
    if(match[1]==='9300063'&&match[2]==='move')return r.fulfill({contentType:'image/svg+xml',body:svg(4,4)});
    const [w,h]=match[1]==='100100'?[40,24]:match[1]==='210100'?[56,48]:[80,64];
    return r.fulfill({contentType:'image/svg+xml',body:svg(w,h)});
   }
   if(url.pathname.includes('/map/')) {
    const mini=url.pathname.endsWith('/minimap');
    if(pictureMode==='unavailable'||(pictureMode==='error'&&!mini))return r.abort();
    const [w,h]=mini?[2767,1561]:pictureMode==='wide'?[3003,409]:pictureMode==='mismatch'?[500,500]:[2677,1363];
    return r.fulfill({contentType:'image/svg+xml',body:svg(w,h)});
   }
   return r.abort();
  }
  if(url.origin!=='http://127.0.0.1:5513')return r.abort();
  let file=path.join(root,decodeURIComponent(url.pathname));
  try {if((await fs.stat(file)).isDirectory())file=path.join(file,'index.html');await fs.access(file);}catch{file=path.join(root,'index.html');}
  const relative=path.relative(root,file);
  const body=process.env.MAP_SIZE_BASELINE==='1'&&['js/pages/maps.js','css/styles.css'].includes(relative)?execFileSync('git',['show',`HEAD:${relative}`],{cwd:root}):await fs.readFile(file);
  return r.fulfill({body,contentType:file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.png')?'image/png':file.endsWith('.svg')?'image/svg+xml':'text/html'});
 });
 context.setDefaultTimeout(15000);
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:5513/?mock=reset');
 await page.waitForFunction(()=>!!localStorage.getItem('ym-mock-db'));
 await page.evaluate(()=>{
  const db=JSON.parse(localStorage.getItem('ym-mock-db'));
  const [snail,slime]=db.catalog_monsters;
  Object.assign(snail,{source_id:'100100',name:'시험 달팽이',image_url:'https://maplestory.io/api/gms/83/mob/100100/render/move'});
  Object.assign(slime,{name:'시험 슬라임',image_url:'https://maplestory.io/api/gms/83/mob/210100/render/move'});
  localStorage.setItem('ym-mock-db',JSON.stringify(db));
 });
 console.log('검사: 시험 맵 로딩');
 delayImages=true;
 await page.goto('http://127.0.0.1:5513/maps/100010000/');
 await page.locator('.map-spawn').first().waitFor();
 await requested;delayImages=false;delayResolve();
 const dims=()=>page.locator('.map-spawn img').evaluateAll(images=>images.filter(x=>x.complete&&x.naturalWidth>8).map(x=>({id:x.closest('a').dataset.spawnMonster,w:x.getBoundingClientRect().width,h:x.getBoundingClientRect().height,nw:x.naturalWidth,nh:x.naturalHeight,styled:x.closest('a').style.getPropertyValue('--mob-w')})));
 if(process.env.MAP_SIZE_BASELINE==='1'){
  await page.waitForFunction(()=>[...document.querySelectorAll('.map-spawn img')].filter(x=>x.naturalWidth>8).length>2);
  const list=await dims(),snail=list.find(x=>x.nw===40),slime=list.find(x=>x.nw===56);
  assert.ok(Math.abs(snail.w/snail.nw-slime.w/slime.nw)>.01);
  console.log('기존 코드 재현: 원본별 배율 불일치',JSON.stringify({snail,slime}));return;
 }
 await page.waitForFunction(()=>[...document.querySelectorAll('.map-spawn img')].length>0&&[...document.querySelectorAll('.map-spawn img')].every(x=>x.complete&&x.naturalWidth>8&&x.closest('a').style.getPropertyValue('--mob-w')));
 const check=async(minimap=false)=>{
  // 폭 변경 뒤 ResizeObserver가 원본 배율을 다시 적용할 때까지 기다린다.
  await page.waitForFunction(minimap=>{const stage=document.querySelector('[data-stage]');if(!stage)return false;const scale=minimap?.5:stage.clientWidth/Number(stage.dataset.frameWidth);return [...document.querySelectorAll('.map-spawn img')].filter(i=>i.complete&&i.naturalWidth>8).every(i=>Math.abs(i.getBoundingClientRect().width/i.naturalWidth-scale)<.002);},minimap);
  // 배율과 표시 크기를 같은 레이아웃 시점에 읽는다(별도 호출 사이의 리사이즈 경합 방지).
  const {list,scale}=await page.evaluate(()=>({scale:document.querySelector('[data-stage]').clientWidth/Number(document.querySelector('[data-stage]').dataset.frameWidth),list:[...document.querySelectorAll('.map-spawn img')].filter(x=>x.complete&&x.naturalWidth>8).map(x=>({w:x.getBoundingClientRect().width,h:x.getBoundingClientRect().height,nw:x.naturalWidth,nh:x.naturalHeight}))}));assert.ok(list.length>2);
  for(const d of list){assert.ok(Math.abs(d.w/d.nw-(minimap?.5:scale))<.002);assert.ok(Math.abs(d.h/d.nh-(minimap?.5:scale))<.002);}
  const snail=list.find(x=>x.nw===40),slime=list.find(x=>x.nw===56);assert.ok(slime.w>snail.w&&slime.h>snail.h);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 };
 await check();
 console.log('검사: 포탈 원점·히든 표시');
 // 원본 포탈의 origin과 숨은 포탈 기본 표시를 함께 확인한다.
 await page.evaluate(()=>{const db=JSON.parse(localStorage.getItem('ym-mock-db'));db.catalog_maps.find(x=>x.source_id===100010000).portals.push({n:'hidden-test',x:300,y:200,to:100000000,t:10,v:false,tp:'portal1'});localStorage.setItem('ym-mock-db',JSON.stringify(db));});
 await page.reload();await page.locator('.map-portal.is-hidden img').waitFor();
 await page.waitForFunction(()=>[...document.querySelectorAll('.map-portal img')].every(i=>i.complete&&i.naturalWidth>0));
 assert.equal(await page.locator('.map-portal.is-hidden').isVisible(),true);
 const portalScale=await page.locator('[data-stage]').evaluate(el=>el.clientWidth/Number(el.dataset.frameWidth));
 for(const [kind,ox,oy,w,h] of [['normal',43,173,87,182],['hidden',44,115,104,118]]){
  const portal=page.locator(`[data-portal-art="${kind}"]`);
  const shape=await portal.evaluate(el=>({w:parseFloat(el.style.width),h:parseFloat(el.style.height),x:new DOMMatrix(getComputedStyle(el).transform).m41,y:new DOMMatrix(getComputedStyle(el).transform).m42}));
  assert.ok(Math.abs(shape.w-w*portalScale)<.02);assert.ok(Math.abs(shape.h-h*portalScale)<.02);assert.ok(Math.abs(shape.x+ox*portalScale)<.02);assert.ok(Math.abs(shape.y+oy*portalScale)<.02);
 }
 console.log('검사: 포탈 애니메이션');
 await page.emulateMedia({reducedMotion:'no-preference'});await page.reload();
 await page.waitForFunction(()=>document.querySelector('[data-portal-art="normal"] img')?.getAttribute('src')!=='img/portals/normal-0.png');
 await page.emulateMedia({reducedMotion:'reduce'});await page.reload();await page.locator('.map-spawn').first().waitFor();
 await page.locator('[data-stage-wrap]').screenshot({path:'/tmp/map-size-pc.png'});
 await page.setViewportSize({width:375,height:812});await check();
 await page.locator('[data-stage-wrap]').screenshot({path:'/tmp/map-size-mobile.png'});
 console.log('검사: 넓은 맵·대체 처리');
 // 뒤틀린 회랑처럼 가로로 긴 맵은 높이 때문에 화면 밖으로 확대하지 않는다.
 pictureMode='wide';
 await page.evaluate(()=>{const db=JSON.parse(localStorage.getItem('ym-mock-db'));Object.assign(db.catalog_maps.find(x=>x.source_id===100010000).render,{w:3003,h:409});localStorage.setItem('ym-mock-db',JSON.stringify(db));});
 for(const width of [1280,375]){
  await page.setViewportSize({width,height:900});await page.reload();await page.locator('[data-stage]').waitFor();
  await page.waitForFunction(()=>document.querySelector('.map-spawn')?.style.getPropertyValue('--mob-w'));
  assert.equal(await page.locator('[data-stage-wrap]').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);await check();
 }
 // 전체 그림 로딩 실패는 좌표에 맞는 미니맵으로 대체한다.
 for(const mode of ['error']){
  pictureMode=mode;await page.reload();await page.locator('[data-map-picture-notice]').waitFor();
  await page.waitForFunction(()=>document.querySelector('.map-spawn')?.style.getPropertyValue('--mob-w'));
  assert.equal(await page.locator('.map-stage.is-full').count(),0);await check(true);
 }
 // 정상 로딩한 전체 맵의 기준만 다르면 이미지는 유지하고 틀린 위치만 숨긴다.
 pictureMode='mismatch';await page.reload();await page.waitForFunction(()=>document.querySelector('[data-map-picture-notice]')?.textContent.includes('전체 맵은 표시'));
 assert.equal(await page.locator('.map-stage.is-full').count(),1);assert.equal(await page.locator('.map-stage-layer').count(),0);
 assert.equal(await page.locator('.map-stage > img').evaluate(img=>img.naturalWidth),500);
 pictureMode='unavailable';await page.reload();await page.waitForFunction(()=>document.querySelector('[data-map-picture-notice]')?.textContent.includes('위치 표시를 숨겼'));
 assert.equal(await page.locator('.map-stage-layer').count(),0);assert.ok(await page.locator('.map-exits [data-portal]').count()>0);
 pictureMode='normal';
 // 전체 그림이 없는 미니맵에도 같은 공통 배율을 적용한다.
 await page.evaluate(()=>{const db=JSON.parse(localStorage.getItem('ym-mock-db'));db.catalog_maps.find(x=>x.source_id===100010000).render=null;localStorage.setItem('ym-mock-db',JSON.stringify(db));});
 await page.reload();await page.waitForFunction(()=>document.querySelector('.map-spawn')?.style.getPropertyValue('--mob-w'));
 await check(true);
 // 그림을 못 불러오는 경우에도 기존 ? 대체 표시가 유지된다.
 await context.route('**/mob/100100/render/**',r=>r.abort());
 await page.reload();await page.locator('.map-spawn .catalog-image-fallback').first().waitFor();
 await page.goto('http://127.0.0.1:5513/maps/100010000/?mock=guest&dev=0');
 await page.locator('.map-portal.is-hidden').waitFor();
 assert.equal(await page.locator('.nav a[href="/maps/"]').count(),1,'비로그인 운영 모드에서도 맵 메뉴 표시');
 assert.equal(await page.locator('[data-edit-map]').count(),0,'수정 권한은 공개하지 않음');
 const moneyIcon=page.locator('.nav img[src="img/meso-bundle.png"]');
 assert.equal(await moneyIcon.count(),1);
 await moneyIcon.evaluate(img=>img.decode());
 assert.equal(await moneyIcon.evaluate(img=>img.naturalWidth),31,'현금·메소 메뉴 실제 아이콘 로딩');
 // 일반/히든 외형은 동작 종류와 독립적으로 무대·이동 목록에 같이 반영된다.
 for(const width of [1280,375]){
  await page.setViewportSize({width,height:900});
  for(const [t,h,hidden] of [[1,false,false],[3,false,false],[8,false,false],[9,false,false],[10,false,false],[2,true,true],[1,null,false]]){
   await page.evaluate(({t,h})=>{const db=JSON.parse(localStorage.getItem('ym-mock-db'));const p=db.catalog_maps.find(x=>x.source_id===100010000).portals[0];Object.assign(p,{t,v:true});if(h===null)delete p.h;else p.h=h;localStorage.setItem('ym-mock-db',JSON.stringify(db));},{t,h});
   await page.reload();await page.locator('.map-portal[data-portal="0"]').waitFor();
   assert.equal(await page.locator('.map-portal[data-portal="0"]').getAttribute('data-portal-art'),hidden?'hidden':'normal');
   assert.equal(await page.locator('.map-exit[data-portal="0"]').evaluate(el=>el.classList.contains('is-hidden')),hidden);
  }
 }
 await page.locator('.map-exits [data-portal]').first().click();
 await page.waitForURL('**/maps/100000000/**');
 await page.getByRole('heading',{name:'헤네시스',exact:true}).waitFor();
 assert.deepEqual(errors,[]);
 console.log('맵 몬스터 크기: PC1280·375 원본 비율/맵 배율/미니맵/지연 로딩/빈 프레임 대체/불러오기 실패/넓은 맵 폭 제한/그림 실패 미니맵 대체·정상 비율 불일치 전체그림 유지 통과');
 await context.close();
}finally{await browser.close();}

}
await verify();
