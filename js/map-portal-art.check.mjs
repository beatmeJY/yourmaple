import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PORTAL_ART,portalFrame} from './map-portal-art.js';
for(const kind of ['normal','hidden']){
 const frames=PORTAL_ART[kind];assert.ok(frames.length>1);
 for(const f of frames){const b=fs.readFileSync(f.src);assert.equal(b.toString('ascii',1,4),'PNG');assert.equal(b.readUInt32BE(16),f.w);assert.equal(b.readUInt32BE(20),f.h);assert.ok(f.delay>0);assert.ok(Number.isFinite(f.ox)&&Number.isFinite(f.oy));}
 assert.equal(portalFrame(kind,0),frames[0]);assert.equal(portalFrame(kind,frames[0].delay),frames[1]);assert.equal(portalFrame(kind,frames.reduce((n,f)=>n+f.delay,0)),frames[0]);
}
assert.equal(portalFrame('unknown'),PORTAL_ART.normal[0]);
console.log('일반·히든 포탈: PNG 프레임 크기/원점/애니메이션 순환 통과');
