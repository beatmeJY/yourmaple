// Playwright: 이동/도착 효과가 원본 포탈·지도 크기를 확대하지 않는지 검증한다.
import fs from 'node:fs';import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN});
try {
 const page=await browser.newPage();await page.setContent(`<style>${fs.readFileSync('css/styles.css','utf8')}</style><div data-map-detail><div class="map-hero"><div class="map-stage" style="width:400px;height:200px"><button class="map-portal" style="width:30px;height:60px"><i></i></button></div></div></div>`);
 const values=await page.evaluate(async()=>{
  const portal=document.querySelector('.map-portal'), detail=document.querySelector('[data-map-detail]'),hero=document.querySelector('.map-hero'),stage=document.querySelector('.map-stage'),result=[];
  for(const cls of ['is-entering','is-arrival']){
   portal.className='map-portal '+cls;detail.classList.toggle('is-warping',cls==='is-entering');hero.classList.toggle('is-arriving',cls==='is-arrival');
   await new Promise(requestAnimationFrame);
   for(const el of [portal.querySelector('i'),stage])for(const a of el.getAnimations()){a.pause();a.currentTime=0;}
   for(const el of [portal.querySelector('i'),stage]){const matrix=new DOMMatrix(getComputedStyle(el).transform);result.push({cls,el:el.tagName,scale:matrix.a});}
  }
  return result;
 });
 if(process.env.PORTAL_MOTION_BASELINE==='1'){assert.ok(values.some(v=>v.scale>=3));console.log('기존 효과 확대 재현',JSON.stringify(values));}
 else {for(const v of values)assert.ok(Math.abs(v.scale-1)<.001,JSON.stringify(v));console.log('포탈·맵 이동/도착 효과: 원본 크기 유지 통과');}
 await page.emulateMedia({reducedMotion:'reduce'});assert.equal(await page.locator('.map-portal i').evaluate(el=>el.getAnimations().length),0);
}finally{await browser.close();}
