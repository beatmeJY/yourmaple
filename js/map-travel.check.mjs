import assert from 'node:assert/strict';import {travelGraph,TRAVEL_ROUTES,travelTimeLabel,travelScheduleLabel,seedPortalLocation,travelPathOptions} from './map-travel.js';import {shortestMapPath} from './map-path.js';
const ids=[...new Set(TRAVEL_ROUTES.flatMap(r=>[r.a,r.b]).concat([100000000,103000000]))];
const maps=ids.map(source_id=>({source_id,portals:[]}));
let g=travelGraph(maps);
assert.equal(shortestMapPath(g,101000000,200000000)[0].portal.travel.seconds,600);
assert.deepEqual(shortestMapPath(g,101000000,200000000,{mode:'travel'}).map(s=>s.to.source_id),[130000000,200000000]);
assert.equal(shortestMapPath(g,200000000,101000000,{mode:'travel'}).reduce((a,s)=>a+s.portal.travel.seconds,0),360);
g=travelGraph(maps,{victoriaScroll:true});
assert.equal(shortestMapPath(g,200000000,101000000,{mode:'travel'}).reduce((a,s)=>a+s.portal.travel.seconds,0),240);
assert.equal(shortestMapPath(g,101000000,130000000,{mode:'travel'})[0].portal.travel.kind,'ship');
assert.equal(shortestMapPath(travelGraph(maps),101010000,240010100),null);
assert.equal(shortestMapPath(travelGraph(maps,{seed:true}),101010000,240010100)[0].portal.travel.kind,'seed');
const raw=[{source_id:101010000,portals:[{to:240010100}]},{source_id:240010100,portals:[{to:101010000}]}];
assert.equal(shortestMapPath(travelGraph(raw),101010000,240010100),null,'씨앗 연결이 공짜 도보로 새지 않아야 함');
assert.equal(shortestMapPath(travelGraph(maps),200080200,200082100),null);
assert.equal(shortestMapPath(travelGraph(maps,{towerScroll:true}),200080200,200082100).length,1);
assert.equal(shortestMapPath(travelGraph(maps),250000100,251000000)[0].portal.travel.seconds,0);
assert.equal(shortestMapPath(travelGraph(maps),230000000,251000000)[0].portal.travel.seconds,0);
assert.equal(shortestMapPath(travelGraph(maps),200000000,250000000)[0].portal.travel.seconds,60);
assert.equal(travelTimeLabel({seconds:null}),'이동 시간 미확인');assert.equal(travelTimeLabel({seconds:0}),'즉시 이동');
assert.ok(travelScheduleLabel({interval:15}).includes('00·15·30·45'));assert.ok(travelScheduleLabel({kind:'ship'}).includes('미확인'));
assert.deepEqual(maps,ids.map(source_id=>({source_id,portals:[]})));
console.log('대륙 교통: 항로/시간·에레브 우회·주문서 단방향·씨앗/마법석 선택·무료도보 유출차단·표시 통과');

const {mapPathOptions,pathMetrics}=await import('./map-path.js');
const choices=mapPathOptions(travelGraph(maps),101000000,200000000);
assert.equal(choices[0].seconds,360);assert.ok(choices.some(c=>c.seconds===600&&c.hops===1));
assert.equal(new Set(choices.map(c=>JSON.stringify(c.steps.map(s=>[s.from.source_id,s.to.source_id,s.portal.n])))).size,choices.length);
assert.ok(choices.length<=3);
const hops=mapPathOptions(travelGraph(maps),101000000,200000000,{mode:'hops'});assert.equal(hops[0].hops,1);
assert.deepEqual(mapPathOptions(travelGraph(maps),1,999),[]);
assert.deepEqual(mapPathOptions(travelGraph(maps),101000000,101000000)[0].steps,[]);
assert.equal(pathMetrics(choices[0].steps).walking,0);
console.log('대안 경로: 에레브6분 추천/직행10분 대안·횟수우선·중복제거·최대3·미연결/동일맵 통과');

const spare=mapPathOptions(travelGraph(maps,{victoriaScroll:true}),200000000,101000000);
assert.ok(!spare.some(a=>spare.some(b=>a!==b&&b.seconds<=a.seconds&&b.hops<a.hops&&b.unknown<=a.unknown&&b.walking<=a.walking)));
const uncertain=[{source_id:1,portals:[{to:2,n:'lift',travel:{kind:'elevator',seconds:null}},{to:3,n:'boat',travel:{kind:'ship',seconds:300}}]},{source_id:2,portals:[]},{source_id:3,portals:[{to:2,n:'walk'}]}];
assert.equal(mapPathOptions(uncertain,1,2)[0].unknown,1,'시간 미상인 짧은 길 대신 확정시간 긴 우회를 무조건 추천하지 않는다');

const seedPoint={n:'portal2',to:240010100,x:-1259,y:546};
assert.equal(seedPortalLocation(101010000,240010100,[seedPoint]),seedPoint);
assert.equal(seedPortalLocation(101010000,240010100,[{...seedPoint,u:true}]),null);
assert.equal(seedPortalLocation(101010000,240010100,[seedPoint,seedPoint]),null);
assert.equal(seedPortalLocation(200000000,240010100,[seedPoint]),null);
assert.equal(seedPortalLocation(240010100,101010000,[{n:'elli00',to:101010000,x:938,y:267}]).n,'elli00');
// NLC 택시(공짜·즉시)와 커닝시티 ↔ 뉴리프시티 지하철(10분마다·1분)
{
  // 지하철은 커닝 지하철매표소(103000100) ↔ NLC역(600010001), 역과 마을은 포탈로 잇는다(운영 자료와 같은 포탈 이름).
  const g=[{source_id:103000000,name:'커닝시티',portals:[{n:'portal12',to:103000100}]},{source_id:103000100,name:'지하철매표소',portals:[{n:'portal1',to:103000000}]},
    {source_id:600010001,name:'NLC역',portals:[{n:'portal1',to:600000000}]},{source_id:600000000,name:'뉴리프시티',portals:[{n:'portal2',to:600010001}]},{source_id:682000000,name:'헌티드 하우스',portals:[]}];
  const taxi=travelPathOptions(g,600000000,682000000)[0];
  assert.equal(taxi.steps[0].portal.travel.kind,'taxi');assert.equal(taxi.fee,0n);assert.equal(taxi.feeUnknown,0);assert.equal(taxi.seconds,0);
  assert.equal(travelPathOptions(g,682000000,600000000)[0].steps[0].portal.travel.kind,'taxi','택시는 왕복');
  const sub=travelPathOptions(g,103000000,682000000)[0];
  assert.deepEqual(sub.steps.map(s=>s.portal.travel?.kind??'walk'),['walk','subway','walk','taxi']);assert.equal(sub.seconds,60);assert.equal(sub.fee,5000n);assert.equal(sub.feeUnknown,0,'지하철 5,000메소');
  assert.equal(travelPathOptions(g,600000000,103000000)[0].steps[1].portal.travel.seconds,60,'지하철은 왕복');
  assert.equal(sub.steps[1].portal.travel.npc['103000100'].name,'벨');assert.equal(sub.steps[1].portal.travel.npc['103000100'].id,9201057);assert.equal(travelPathOptions(g,600000000,103000000)[0].steps[1].portal.travel.npc['600010001'].name,'NLC 개찰구');
  assert.equal(travelScheduleLabel(sub.steps[1].portal.travel),'매시 00·10·20·30·40·50분 출발');
}
// 빅토리아 중형택시·마을 귀환 주문서(return_map)·무릉 사원 학(2026-12-15)
{
  const towns=[104000000,100000000,102000000,101000000,103000000,120000000];
  const g=[...towns.map(source_id=>({source_id,portals:[]})),
    {source_id:100010000,name:'헤네시스 동쪽 언덕',return_map:100000000,portals:[{n:'east00',to:101010101}]},
    {source_id:101010101,name:'엘리니아 동쪽숲',return_map:101000000,portals:[]},
    {source_id:250000000,portals:[{n:'portal6',to:250000100}]},{source_id:250000100,portals:[{n:'out',to:250000000}]},{source_id:251000000,portals:[]}];
  const t=travelPathOptions(g,102000000,120000000)[0];
  assert.equal(t.steps.length,1);assert.equal(t.steps[0].portal.travel.kind,'taxi');assert.equal(t.feeUnknown,1,'빅토리아 택시 요금 미확인');
  assert.equal(t.steps[0].portal.travel.npc['102000000'].id,1022001);
  const r=travelPathOptions(g,100010000,101000000)[0];
  assert.deepEqual(r.steps.map(s=>s.portal.travel?.kind??'walk'),['walk','return'],'엘리니아 동쪽숲까지 걸어가 마을 귀환서');
  assert.equal(r.fee,0n);assert.equal(r.feeUnknown,0,'귀환서는 무료');
  assert.equal(travelPathOptions(g,250000000,251000000)[0].steps.at(-1).portal.travel.kind,'crane','무릉 → 무릉 사원 → 학');
  assert.equal(travelPathOptions(g,251000000,250000000)[0].steps[0].portal.travel.kind,'crane');
}
// 층이 나뉜 맵에서도 귀환서는 어느 층에서나 쓸 수 있다.
{
  const g=[{source_id:610010103,portals:[{n:'A4_4',to:610010005,tp:'portal4'}]},{source_id:610010005,return_map:682000000,portals:[{n:'portal1',to:610020000}]},{source_id:610020000,portals:[]},{source_id:682000000,portals:[]}];
  assert.deepEqual(shortestMapPath(travelGraph(g),610010103,682000000).map(s=>s.portal.n),['A4_4','마을 귀환 주문서']);
}
console.log('빅토리아 택시·마을 귀환서·무릉 사원 학 통과');
