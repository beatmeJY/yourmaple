import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PORTAL_ART,portalFrame,isHiddenPortal} from './map-portal-art.js';
for(const kind of ['normal','hidden']){
 const frames=PORTAL_ART[kind];assert.ok(frames.length>1);
 for(const f of frames){const b=fs.readFileSync(f.src);assert.equal(b.toString('ascii',1,4),'PNG');assert.equal(b.readUInt32BE(16),f.w);assert.equal(b.readUInt32BE(20),f.h);assert.ok(f.delay>0);assert.ok(Number.isFinite(f.ox)&&Number.isFinite(f.oy));}
 assert.equal(portalFrame(kind,0),frames[0]);assert.equal(portalFrame(kind,frames[0].delay),frames[1]);assert.equal(portalFrame(kind,frames.reduce((n,f)=>n+f.delay,0)),frames[0]);
}
assert.equal(portalFrame('unknown'),PORTAL_ART.normal[0]);

for(const t of [1,2,3,7,8,9,10,11,999]) {
 assert.equal(isHiddenPortal({t,v:true,h:false}),false);
 assert.equal(isHiddenPortal({t,v:true,h:true}),true);
 assert.equal(isHiddenPortal({t,v:true}),false);
 assert.equal(isHiddenPortal({t,v:false}),true);
}
assert.equal(isHiddenPortal({t:2,v:false,h:false}),false,"명시한 외형을 보임 플래그보다 우선");
assert.equal(isHiddenPortal({}),false,"미확인 외형을 종류번호만으로 히든이라 단정하지 않음");

console.log('일반·히든 포탈: 외형/동작 분리·기존 보임 대체·PNG 프레임/원점/순환 통과');
