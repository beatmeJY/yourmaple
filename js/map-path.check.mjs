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
// 잊힌 길(610010005)은 아래층으로 들어오면 아래층 포탈로만 나간다(실제 포탈 이름).
{
  const F=610010005;
  const g=[
    {source_id:610010103,name:'뒤틀린 길4',portals:[{n:'A4_4',to:F,tp:'portal4'}]},
    {source_id:610020000,name:'영웅의 골짜기1',portals:[{n:'CM1_AA',to:F,tp:'portal1'}]},
    {source_id:F,name:'잊힌 길',portals:[{n:'portal1',to:610020000,tp:''},{n:'portal2',to:610010201,tp:'portal3'},{n:'portal3',to:610010004,tp:'portal5'},{n:'portal4',to:610010103,tp:'A4_4'},{n:'portal5',to:610010202,tp:''},{n:'portal6',to:610010002,tp:''}]},
    {source_id:610010201,portals:[{n:'portal3',to:F,tp:'portal2'}]},{source_id:610010004,portals:[]},
    {source_id:610010202,portals:[{n:'B3_1',to:F,tp:'portal5'}]},{source_id:610010002,portals:[]},
  ];
  assert.equal(shortestMapPath(g,610010103,610020000),null,'아래층으로 들어와 위층 포탈(영웅의 골짜기)로 못 나감');
  assert.equal(shortestMapPath(g,610010103,610010002),null,'아래층 → 위층 portal6 못 감');
  assert.deepEqual(shortestMapPath(g,610010103,610010004).map(s=>s.portal.n),['A4_4','portal3'],'아래층끼리는 감');
  assert.deepEqual(shortestMapPath(g,610020000,610010202).map(s=>s.portal.n),['CM1_AA','portal5'],'위층끼리는 감');
  assert.equal(shortestMapPath(g,610020000,610010201),null,'위층 → 아래층 portal2 못 감');
  assert.equal(shortestMapPath(g,F,610010004).length,1,'잊힌 길에서 출발하면 어느 층이든 시작');
  assert.equal(shortestMapPath(g,610010103,F).length,1,'잊힌 길이 도착지면 어느 층이든 도착');
}

// 갈림길 1·2·3: 위에서 아래로 떨어질 수 있지만 아래에서 위로 오를 수 없다.
for (const [mapId, upper, lower, originalUpper, originalLower] of [
  [610010200, 'B1_1', 'B1_4', 'B1_1', 'B1_4'],
  [610010201, 'portal1', 'portal6', 'B2_2', 'B2_4'],
  [610010202, 'B3_1', 'B3_4', 'B3_1', 'B3_4'],
]) {
  const graph = [
    {source_id: 1, portals: [{n: 'enterUpper', to: mapId, tp: originalUpper}]},
    {source_id: 2, portals: [{n: 'enterLower', to: mapId, tp: originalLower}]},
    {source_id: 3, portals: [{n: 'enterUnknown', to: mapId, tp: ''}]},
    {source_id: mapId, portals: [{n: upper, to: 4}, {n: lower, to: 5}]},
    {source_id: 4, portals: []},
    {source_id: 5, portals: []},
  ];
  assert.equal(shortestMapPath(graph, 1, 4).length, 2, '위층 → 위층');
  assert.equal(shortestMapPath(graph, 1, 5).length, 2, '위층 → 아래층');
  assert.equal(shortestMapPath(graph, 2, 5).length, 2, '아래층 → 아래층');
  assert.equal(shortestMapPath(graph, 2, 4), null, '아래층 → 위층 불가');
  assert.equal(shortestMapPath(graph, 3, 4), null, '도착 층 미확인 → 위층 경로 제외');
  assert.equal(shortestMapPath(graph, 3, 5).length, 2, '도착 층 미확인 → 공통 접근 가능한 아래층');
  assert.equal(shortestMapPath(graph, mapId, 4), null, '출발 층 미확인 시 아래층 기준');
  assert.equal(shortestMapPath(graph, mapId, 4, {startZone: 0}).length, 1, '위층 출발 선택');
  assert.equal(shortestMapPath(graph, mapId, 5, {startZone: 0}).length, 1, '위층 출발 후 아래층으로 이동');
  assert.equal(shortestMapPath(graph, mapId, 4, {startZone: 1}), null, '아래층 출발 선택');
}
