import assert from 'node:assert/strict';
import {shipLabel,routeMapLabel,routeFareLabel,routeReason} from './map-path-summary.js';
import {travelGraph,travelPathOptions,TRAVEL_ROUTES} from './map-travel.js';
const maps=[...new Set(TRAVEL_ROUTES.flatMap(r=>[r.a,r.b]))].map(source_id=>({source_id,portals:[]}));
const graph=travelGraph(maps,{seed:true,towerScroll:true,victoriaScroll:true});
const edge=(a,b)=>graph.find(m=>m.source_id===a).portals.find(p=>p.to===b).travel;
assert.equal(edge(101000000,130000000).meso,1000);assert.equal(edge(130000000,200000000).meso,1000);assert.equal(edge(200000000,130000000).meso,1000);
assert.equal(edge(101000000,200000000).meso,6000);assert.equal(edge(101010000,240010100).meso,30000);assert.equal(edge(200000000,250000000).meso,1000);
assert.equal(edge(130000000,101000000).meso,6000,'별도 정정 없는 역방향 배 기본 요금');
assert.equal(edge(250000000,251000000).meso,null);assert.equal(edge(230000000,251000000).meso,null);
const route={hops:2,shipCount:1,shipSeconds:240,shipUnknown:0,fee:31000n,feeUnknown:1,required:['seed','victoriaScroll']};
assert.equal(shipLabel(route),'배 4분');assert.equal(shipLabel({...route,shipCount:0}),'배 안 탐');
assert.equal(routeMapLabel(route),'총 3개 맵 · 중간 경유 1개');assert.ok(routeFareLabel(route).includes('31,000'));assert.ok(routeFareLabel(route).includes('별도'));
assert.equal(routeReason(route,[route]).category,'유료 지름길');
const direct={...route,hops:1,required:[],fee:6000n,feeUnknown:0};assert.ok(routeReason(direct,[route,direct]).reason.includes('맵이 가장 적'));
assert.ok(routeReason({...direct,shipCount:0},[route,direct]).reason.includes('빠를 수도'));
maps.find(m=>m.source_id===101000000).portals.push({to:101010000,n:'north'});
const choices=travelPathOptions(maps,200000000,240010100,{mode:'travel'});assert.ok(choices.some(r=>r.required.includes('seed')));
assert.ok(travelPathOptions(maps,200000000,240010100,{mode:'travel',includePaid:false}).every(r=>!r.required.length));
console.log('경로 요약: 배 시간/맵 수·유료/무배/경유 이유·방향별요금·BigInt·미상별도·준비물 대안 통과');

assert.equal(edge(101000000,310000000).meso,800);assert.equal(edge(101000000,310000000).seconds,140);assert.equal(shipLabel({...route,shipSeconds:140}),'배 2분 20초');

assert.equal(edge(310000000,200000000).meso,800);assert.equal(edge(310000000,200000000).seconds,260);
assert.equal(graph.find(m=>m.source_id===200000000).portals.some(p=>p.to===310000000),false,'에델슈타인 역방향 항로는 임의 생성하지 않는다');
assert.equal(shipLabel({...route,shipSeconds:260}),'배 4분 20초');
