// Playwright: 길찾기 선택·최단 경로·조건·교환·직접입력 무효화·상세출발지·모바일 확인.
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright'),root=path.resolve(new URL('..',import.meta.url).pathname);
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN});
try{
 const context=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce'});
 await context.route('**/*',async r=>{const u=new URL(r.request().url());if(u.hostname==='maplestory.io'&&/\/map\/(100|200|300)\/render/.test(u.pathname))return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="#243b35"/></svg>'});if(u.origin!=='http://127.0.0.1:5518')return r.abort();let f=path.join(root,decodeURIComponent(u.pathname));try{if((await fs.stat(f)).isDirectory())f=path.join(f,'index.html');await fs.access(f);}catch{f=path.join(root,'index.html');}return r.fulfill({body:await fs.readFile(f),contentType:f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.png')?'image/png':'text/html'});});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:5518/?mock=reset');await page.waitForFunction(()=>localStorage.getItem('ym-mock-db'));
 await page.goto('http://127.0.0.1:5518/maps/');await page.locator('[data-path-input=from]').waitFor();
 await page.evaluate(()=>{const db=JSON.parse(localStorage.getItem('ym-mock-db'));db.catalog_maps=[
 {id:'p1',source_id:100,name:'출발마을',street_name:'빅토리아',portals:[{to:200,n:'east',x:100,y:100},{to:300,n:'quest',c:true,x:300,y:100}]},
 {id:'p2',source_id:200,name:'중간숲',street_name:'빅토리아',portals:[{to:300,n:'hidden',h:true,x:250,y:100}]},
 {id:'p3',source_id:300,name:'목적마을',street_name:'빅토리아',portals:[]},
 {id:'p4',source_id:400,name:'고립섬',street_name:'섬',portals:[]},
 {id:'crossroads3',source_id:610010202,name:'갈림길3',street_name:'크림슨우드',portals:[{to:501,n:'B3_1'},{to:502,n:'B3_4'}]},
 {id:'crossroads-upper',source_id:501,name:'상층종점',street_name:'크림슨우드',portals:[]},
 {id:'crossroads-lower',source_id:502,name:'하층종점',street_name:'크림슨우드',portals:[]},
 ...Array.from({length:1001},(_,i)=>({id:`f${i}`,source_id:1000+i,name:`추가맵${i}`,street_name:'페이지검증',portals:[]})), ...[[101000000,'빅토리아로드 : 엘리니아'],[200000000,'오르비스'],[130000000,'에레브'],[250000000,'무릉'],[251000000,'백초마을'],[230000000,'아쿠아리움'],[101010000,'씨앗입구'],[240010100,'씨앗출구']].map(([source_id,name])=>({id:`t${source_id}`,source_id,name,street_name:'교통검증',portals:[]}))];for(const m of db.catalog_maps.filter(m=>[100,200,300].includes(m.source_id)))m.render={v:'gms/92',ox:0,oy:0,w:400,h:200};localStorage.setItem('ym-mock-db',JSON.stringify(db));});
 await page.reload();await page.locator('[data-path-input=from]').fill('추가맵');await page.locator('[data-path-matches=from] button').nth(1).click();assert.equal(await page.locator('[data-path-matches=from] button').count(),0);assert.ok(!(await page.locator('[data-path-input=from]').inputValue()).includes(' · 1001'));await page.locator('[data-path-input=from]').fill('추가맵');await page.locator('[data-map-refresh]').click();assert.equal(await page.locator('[data-path-matches=from] button').count(),0);
 await page.evaluate(()=>{const db=JSON.parse(localStorage.getItem('ym-mock-db'));db.catalog_maps.push(...Array.from({length:30},(_,i)=>({id:`search-${i}`,source_id:900100000+i,name:`엘리니아 앞 숲 ${i}`,street_name:'검색 검증',portals:[]})));db.catalog_map_monsters??=[];for(let i=0;i<30;i++)db.catalog_map_monsters.push({map_id:`search-${i}`,monster_id:db.catalog_monsters[0].id});localStorage.setItem('ym-mock-db',JSON.stringify(db));});
 await page.reload();await page.locator('[data-map-search]').fill('엘리니아');await page.waitForFunction(()=>document.querySelector('.map-card h2')?.textContent==='빅토리아로드 : 엘리니아');
 for(const key of ['from','to']){await page.locator(`[data-path-input="${key}"]`).fill('엘리니아');assert.equal(await page.locator(`[data-path-matches="${key}"] button b`).first().innerText(),'빅토리아로드 : 엘리니아');await page.locator(`[data-path-input="${key}"]`).press('Escape');}
 await page.locator('[data-map-search]').fill('');
 const pick=async(key,name)=>{await page.locator(`[data-path-input="${key}"]`).fill(name);await page.locator(`[data-path-matches="${key}"] button`).first().click();};
 for(const width of [1280,375]){
  await page.setViewportSize({width,height:900});await page.locator('[data-path-input="from"]').waitFor();await page.locator('.map-path-settings').evaluate(el=>({open:el.open}));await page.locator('.map-path-settings > summary').click();await page.locator('[data-path-conditional]').uncheck();await page.locator('[data-path-paid]').uncheck();
  // 정확한 이름 Enter → 목적지 초점 → Enter로 탐색. 한글 조합 확정은 탐색하지 않음.
  await page.locator('[data-path-input="from"]').fill('출발마을');
  await page.locator('[data-path-input="from"]').dispatchEvent('keydown',{key:'Enter',isComposing:true});
  assert.equal(await page.locator('[data-path-input="from"]').evaluate(el=>el.classList.contains('is-chosen')),false);
  await page.locator('[data-path-input="from"]').press('Enter');
  assert.equal(await page.locator('[data-path-input="to"]').evaluate(el=>el===document.activeElement),true);
  await page.locator('[data-path-input="to"]').fill('목적마을');await page.locator('[data-path-input="to"]').press('Enter');

  assert.equal(await page.locator('[data-route-map-count]').first().innerText(),'3');assert.equal(await page.locator('[data-route-stop]').count(),0);await page.locator('[data-choose-route]').first().click();assert.equal(await page.locator('[data-route-stop]').count(),3);await page.waitForFunction(()=>document.querySelectorAll('[data-route-portal]').length===2);const pin=await page.locator('[data-route-portal]').first().evaluate(el=>({left:el.style.left,top:el.style.top}));assert.deepEqual(pin,{left:'25%',top:'50%'});assert.equal(await page.locator('[data-map-browse]').isVisible(),false);
  assert.ok((await page.locator('[data-path-route]').innerText()).includes('hidden'));
  await page.locator('[data-path-conditional]').check();await page.locator('.map-path-submit').click();assert.equal(await page.locator('[data-route-map-count]').first().innerText(),'2');
  await page.locator('[data-path-swap]').click();await page.locator('.map-path-submit').click();assert.ok((await page.locator('[data-path-route]').innerText()).includes('경로를 찾지 못했어요'));
  await pick('to','목적마을');await page.locator('.map-path-submit').click();assert.ok((await page.locator('[data-path-route]').innerText()).includes('이미 도착'));
  await page.locator('[data-path-input="to"]').fill('없는이름');await page.locator('.map-path-submit').click();await page.locator('.map-path-submit').click();assert.ok((await page.locator('[data-path-route]').innerText()).includes('선택해 주세요'));
  await pick('from','출발마을');await pick('to','목적마을');await page.locator('.map-path-submit').click();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);if(width===1280){const boxes=await Promise.all(['[data-map-search]','[data-path-input=from]','[data-path-input=to]','.map-path-submit','[data-map-refresh]'].map(sel=>page.locator(sel).evaluate(el=>({y:el.getBoundingClientRect().y,h:el.getBoundingClientRect().height}))));for(const b of boxes){assert.equal(b.h,48);assert.ok(Math.abs(b.y-boxes[0].y)<1,'입력창/버튼 높이와 기준선 일치');}}
  await pick('from','갈림길3');await pick('to','상층종점');
  assert.equal(await page.locator('[data-path-start-zone]').isVisible(),true);
  assert.equal(await page.locator('[data-path-start-zone]').inputValue(),'1');
  await page.locator('.map-path-submit').click();
  assert.ok((await page.locator('[data-path-route]').innerText()).includes('경로를 찾지 못'));
  await page.locator('[data-path-start-zone]').selectOption('0');await page.locator('.map-path-submit').click();
  assert.equal(await page.locator('[data-route-map-count]').first().innerText(),'2');
  await pick('to','하층종점');await page.locator('.map-path-submit').click();
  assert.equal(await page.locator('[data-route-map-count]').first().innerText(),'2');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await pick('from','출발마을');await pick('to','목적마을');
  assert.equal(await page.locator('[data-path-start-zone]').isVisible(),false);
  await page.locator('.map-path-settings > summary').click();await page.locator('.map-search-toolbar').screenshot({path:`/tmp/ym-map-path-inline-${width}.png`});
 }
 await pick('from','엘리니아');await page.locator('.map-path-settings > summary').click();await pick('to','오르비스');await page.locator('.map-path-submit').click();
 assert.ok((await page.locator('.map-path-choice').first().innerText()).includes('배 6분'));assert.ok((await page.locator('[data-path-route]').innerText()).includes('배 10분'));assert.ok(await page.locator('.map-path-choice').count()>=2);await page.locator('.map-path-choice').filter({hasText:'배 10분'}).locator('[data-choose-route]').click();await page.locator('[data-route-stop]').first().locator('[data-route-picture] .hint').waitFor();assert.ok((await page.locator('[data-path-route]').innerText()).includes('00·15·30·45'));
 await page.locator('[data-path-mode]').selectOption('travel');await page.locator('.map-path-submit').click();assert.ok((await page.locator('[data-path-route]').innerText()).includes('배 6분'));
 await pick('from','오르비스');await pick('to','엘리니아');await page.locator('[data-path-victoria-scroll]').check();await page.locator('.map-path-submit').click();assert.ok((await page.locator('[data-path-route]').innerText()).includes('배 4분'));
 await pick('from','씨앗입구');await pick('to','씨앗출구');await page.locator('.map-path-submit').click();assert.ok((await page.locator('[data-path-route]').innerText()).includes('경로를 찾지 못'));
 await page.locator('[data-path-seed]').check();await page.locator('.map-path-submit').click();assert.ok(await page.locator('[data-path-route] [title="마법의 씨앗"]').count());
 await page.locator('[data-path-route]').screenshot({path:'/tmp/ym-map-path-alternatives.png'});await page.locator('[data-path-back]').click();assert.equal(await page.locator('[data-map-browse]').isVisible(),true);assert.equal(await page.locator('[data-path-route]').isVisible(),false);await page.locator('.map-path-submit').click();await page.locator('[data-map-search]').fill('중간숲');assert.equal(await page.locator('[data-map-browse]').isVisible(),true);await page.locator('[data-map-search]').fill('');
 await page.goto('http://127.0.0.1:5518/maps/100/');await page.locator('[data-map-path]').click();await page.waitForURL('**/maps/?from=100');assert.ok((await page.locator('[data-path-input="from"]').inputValue()).startsWith('출발마을'));
 await pick('to','목적마을');await page.locator('.map-path-submit').click();await page.locator('[data-choose-route]').first().click();await page.locator('.map-path-route a').last().click();await page.waitForURL('**/maps/300/');assert.equal(await page.locator('dialog.map-path-dialog').count(),0);
 await page.locator('.transport-toggle').click();await page.locator('[data-ship-route]').selectOption('15');assert.equal(await page.locator('[data-ship-route]').inputValue(),'15');assert.equal(await page.locator('.transport-panel').evaluate(el=>el.scrollWidth>el.clientWidth),false);
 assert.deepEqual(errors,[]);console.log('맵 길찾기 UI: PC1280/375 검색·선택·최단·조건·교환·동일/불가·입력무효화·상세출발지·경로맵이동 통과');
}finally{await browser.close();}
