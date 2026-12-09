import { travelDurationLabel } from './map-travel.js';
import { formatCount } from './format.js';
export const PATH_ITEMS={seed:'마법의 씨앗',towerScroll:'마법석 활성화 주문서',victoriaScroll:'빅토리아 마을 귀환 주문서'};
export const shipLabel = route => route.shipCount ? (route.shipUnknown?`배 ${travelDurationLabel(route.shipSeconds)} + 미확인`:`배 ${travelDurationLabel(route.shipSeconds)}`) : '배 안 탐';
export const routeMapLabel = route => `총 ${route.hops+1}개 맵 · 중간 경유 ${Math.max(0,route.hops-1)}개`;
export const routeFareLabel = route => route.feeUnknown&&route.fee===0n?'요금 미확인':`${route.feeUnknown?'확인된 요금 ':''}${formatCount(route.fee)} 메소${route.feeUnknown?' + 미확인 요금 별도':''}`;
export function routeReason(route,routes){
  const minMaps=Math.min(...routes.map(r=>r.hops));
  const shortest=route.hops===minMaps;
  const paid=(route.required??[]).length>0;
  if(paid)return {category:'유료 지름길',reason:`씨앗·주문서로 배나 도보 구간을 줄이는 동선이에요.${shortest?' 거치는 맵 수도 가장 적어요.':''} 보행·배 대기 시간은 별도예요.`};
  if(!route.shipCount)return {category:'배 안 탐',reason:`배를 기다리지 않는 선택지예요.${shortest?' 거치는 맵 수도 가장 적어요.':''} 도보·다른 이동수단의 소요 시간에 따라 배보다 빠를 수도 있어요.`};
  if(shortest)return {category:'배 경유',reason:'비교한 선택지 중 거치는 맵이 가장 적어요. 배 대기 시간은 따로 확인해 주세요.'};
  const recommended=routes[0];
  if(route!==recommended&&route.fee<recommended.fee&&route.feeUnknown<=recommended.feeUnknown)return {category:'배 경유',reason:`추천 경로보다 확인된 요금이 ${formatCount(recommended.fee-route.fee)}메소 적어요. 배 시간과 도보 구간 수를 함께 비교해 주세요.`};
  const ships=routes.filter(r=>r.shipCount);
  if(route.shipSeconds===Math.min(...ships.map(r=>r.shipSeconds)))return {category:'배 경유',reason:'비교한 배 경로 중 배를 타는 시간이 가장 짧아요. 환승·보행·탑승 대기는 별도예요.'};
  return {category:'배 경유',reason:'다른 항로로 가는 대안이에요. 배 이동 시간과 경유 맵 수·요금을 비교해 선택하세요.'};
}

export function routeReasonBadge(route,routes){
  if((route.required??[]).length)return '배·도보 단축';
  if(route.hops===Math.min(...routes.map(r=>r.hops)))return '맵 이동 최소';
  if(!route.shipCount)return '배 대기 없음';
  if(route!==routes[0]&&route.fee<routes[0].fee&&route.feeUnknown<=routes[0].feeUnknown)return '요금 절약';
  return '배 탑승시간 단축';
}
