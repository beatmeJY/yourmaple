import assert from 'node:assert/strict';
import {shortestMapPath} from './map-path.js';
const maps=[
 {source_id:1,portals:[{to:2,n:'a'},{to:3,n:'shortcut',c:true},{to:999}]},
 {source_id:2,portals:[{to:1},{to:3,n:'b'}]},
 {source_id:3,portals:[{to:4,n:'hidden',h:true}]},
 {source_id:4,portals:[]}, {source_id:5,portals:[]}
];
const snapshot=structuredClone(maps);
assert.deepEqual(shortestMapPath(maps,1,4).map(s=>s.to.source_id),[2,3,4]);
assert.deepEqual(shortestMapPath(maps,'1','4',{includeConditional:true}).map(s=>s.to.source_id),[3,4]);
assert.equal(shortestMapPath(maps,1,4)[2].portal.h,true);
assert.equal(shortestMapPath(maps,4,1),null,'반대 방향을 임의로 만들지 않는다');
assert.equal(shortestMapPath(maps,1,5),null);
assert.equal(shortestMapPath(maps,1,999),null);
assert.deepEqual(shortestMapPath(maps,1,1),[]);
assert.deepEqual(maps,snapshot);
const duplicates=[{source_id:1,portals:[{to:2,c:true,n:'conditional'},{to:2,n:'plain'}]},{source_id:2,portals:[]}];
assert.equal(shortestMapPath(duplicates,1,2,{includeConditional:true})[0].portal.n,'plain');
// 천 건을 넘는 그래프도 마지막까지 탐색한다.
const large=Array.from({length:1124},(_,i)=>({source_id:i,portals:i<1123?[{to:i+1}]:[]}));
assert.equal(shortestMapPath(large,0,1123).length,1123);
console.log('맵 길찾기: 최단 이동·단방향·순환·조건/히든·도달불가·동일맵·대규모·원본보존 통과');
