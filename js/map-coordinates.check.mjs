import assert from 'node:assert/strict';import {mapPoint} from './map-coordinates.js';
const f={x:-2031,y:-298,w:3362,h:2463};assert.deepEqual(mapPoint(f,-2031,-298),{left:0,top:0});assert.deepEqual(mapPoint(f,1331,2165),{left:100,top:100});
assert.equal(mapPoint(f,-99999,0),null);assert.equal(mapPoint(f,0,99999),null);assert.equal(mapPoint(f,null,0),null);assert.equal(mapPoint(f,'0',0),null);assert.equal(mapPoint(f,NaN,0),null);assert.equal(mapPoint({...f,w:0},0,0),null);assert.equal(mapPoint({...f,x:NaN},0,0),null);
assert.ok(mapPoint(f,1120,-174));console.log('맵 좌표: 원본 위치·경계·잘못된 좌표의 가장자리 강제배치 방지 통과');
