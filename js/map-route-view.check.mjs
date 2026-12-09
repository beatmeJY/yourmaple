import assert from 'node:assert/strict';
import {routePortalPosition} from './map-route-view.js';
const frame={w:400,h:200,x:-100,y:-50};
assert.deepEqual(routePortalPosition(frame,{x:0,y:50}),{x:25,y:50});
assert.equal(routePortalPosition(frame,{x:0,y:50,u:'unverified'}),null);
assert.equal(routePortalPosition(frame,{x:0,y:50,travel:{kind:'ship'}}),null);
assert.equal(routePortalPosition(frame,{x:900,y:50}),null);
assert.equal(routePortalPosition(null,{x:0,y:50}),null);
console.log('경로 지도: 원점/배율·교통 좌표 미조작·미확인/그림 밖 포탈 숨김 통과');

assert.equal(routePortalPosition({...frame,x:null},{x:0,y:50}),null);
assert.equal(routePortalPosition({...frame,w:0},{x:0,y:50}),null);
