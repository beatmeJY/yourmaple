import { arrivalZone, canLeaveZone, hasDirectionalFloors } from "./map-portals.js";
// 방향별 연결을 그대로 사용한다. 보행 시간이 없으므로 실제 최단 시간이라고 표현하지 않는다.
export function shortestMapPath(maps, from, to, { includeConditional = false, mode = 'hops', blockedEdges = new Set(), startZone } = {}) {
  const byId = new Map(maps.map(m => [String(m.source_id), m]));
  from = String(from); to = String(to);
  if (!byId.has(from) || !byId.has(to)) return null;
  // 층이 나뉜 맵은 "맵#무리" 칸으로 따로 센다. 갈림길의 출발 층을 모르면 아래층에서 시작하는 경로를 고른다.
  const base = key => key.split('#')[0];
  const start = hasDirectionalFloors(from) ? from + "#" + (startZone === 0 ? 0 : 1) : from;
  const previous = new Map([[start, null]]), costs = new Map([[start,[0,0,0]]]), pending = new Set([start]);
  let reached = null;
  const compare=(a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2];
  while(pending.size){
    let current=null;for(const id of pending)if(current===null||compare(costs.get(id),costs.get(current))<0)current=id;
    pending.delete(current);if(base(current)===to){reached=current;break;}
    const here=base(current),zone=current.includes('#')?Number(current.split('#')[1]):-1;
    const portals = [...(byId.get(here).portals ?? [])].sort((a,b)=>Number(!!a.c)-Number(!!b.c))
      .filter(p=>p.travel||canLeaveZone(here,zone,p.n));
    for(const portal of portals){
      const target=String(portal.to),arrive=arrivalZone(target,portal.tp);
      const next=arrive<0?target:`${target}#${arrive}`;
      if((!includeConditional&&portal.c)||!byId.has(target)||blockedEdges.has(pathEdgeKey(here,portal)))continue;
      const old=costs.get(current),travel=portal.travel;
      const cost=mode==='travel'?[old[0]+Number(!!travel&&travel.seconds==null),old[1]+(travel?.seconds??0),old[2]+1]:[0,0,old[2]+1];
      if(costs.has(next)&&compare(cost,costs.get(next))>=0)continue;
      costs.set(next,cost);previous.set(next,{from:current,portal});pending.add(next);
    }
  }
  if(!reached)return null;
  const steps=[];
  for(let id=reached;previous.get(id);){const edge=previous.get(id);steps.push({from:byId.get(base(edge.from)),to:byId.get(base(id)),portal:edge.portal});id=edge.from;}
  return steps.reverse();
}

export const pathEdgeKey = (from, portal) => JSON.stringify([String(from), String(portal.to), portal.n ?? '', portal.travel?.kind ?? 'portal']);
export function pathMetrics(steps) {
  return {
    hops: steps.length,
    shipUnknown: steps.filter(s=>s.portal.travel?.kind==='ship'&&s.portal.travel.seconds==null).length,
    shipCount: steps.filter(s=>s.portal.travel?.kind==='ship').length,
    shipSeconds: steps.filter(s=>s.portal.travel?.kind==='ship').reduce((sum,s)=>sum+(s.portal.travel.seconds??0),0),
    fee: steps.reduce((sum,s)=>sum+(s.portal.travel?.meso==null?0n:BigInt(s.portal.travel.meso)),0n),
    feeUnknown: steps.filter(s=>s.portal.travel&&s.portal.travel.meso==null).length,
    walking: steps.filter(s => !s.portal.travel).length,
    seconds: steps.reduce((sum,s) => sum+(s.portal.travel?.seconds??0),0),
    unknown: steps.filter(s=>s.portal.travel && s.portal.travel.seconds==null).length,
    transit: steps.filter(s=>s.portal.travel).map(s=>s.portal.travel.kind),
  };
}
// 시간/횟수 우선 경로와 주요 교통 구간을 피한 경로를 비교한다. 모든 가능한 길의 전수 열거는 아니다.
export function mapPathOptions(maps, from, to, options = {}) {
  const candidates = [], seen = new Set();
  const add = (mode, blockedEdges = new Set()) => {
    const steps = shortestMapPath(maps, from, to, {...options, mode, blockedEdges});
    if(!steps)return;
    const key=JSON.stringify(steps.map(s=>pathEdgeKey(s.from.source_id,s.portal)));
    if(seen.has(key))return;
    seen.add(key);candidates.push({steps,...pathMetrics(steps)});
  };
  add('travel');add('hops');
  const ships=new Set(maps.flatMap(m=>(m.portals??[]).filter(p=>p.travel?.kind==='ship').map(p=>pathEdgeKey(m.source_id,p))));
  if(ships.size)add('travel',ships);
  const bases=[...candidates];
  const avoid=new Set();
  for(const route of bases)for(const step of route.steps.filter(s=>s.portal.travel).slice(0,8))avoid.add(pathEdgeKey(step.from.source_id,step.portal));
  // 교통편이 없는 길도 처음 몇 갈림길을 피한 대안을 확인한다.
  if(!avoid.size && bases[0])for(const step of bases[0].steps.slice(0,3))avoid.add(pathEdgeKey(step.from.source_id,step.portal));
  for(const edge of [...avoid].slice(0,8))add('travel',new Set([edge]));
  const mode=options.mode??'travel';
  // 어느 항목도 낫지 않은 우회(예: 같은 4분 배+주문서 뒤 불필요한 도보 10회)는 제외한다.
  const useful=candidates.filter(route=>!candidates.some(other=>other!==route
    && ['hops','walking','seconds','unknown','fee','feeUnknown'].every(k=>other[k]<=route[k])
    && ['hops','walking','seconds','unknown','fee','feeUnknown'].some(k=>other[k]<route[k])));
  useful.sort((a,b)=>mode==='hops' ? a.hops-b.hops||a.unknown-b.unknown||a.seconds-b.seconds : a.unknown-b.unknown||a.seconds-b.seconds||a.hops-b.hops);
  // 같은 이동수단 구성의 불필요한 먼 우회는 빼되 직행/경유/다른 교통수단 선택은 남긴다.
  // 최소 이동 경로의 시간이 미상이면 긴 확정시간 우회보다 먼저 보여 주고 미상임을 알린다.
  const fewest=[...useful].sort((a,b)=>a.hops-b.hops||a.unknown-b.unknown||a.seconds-b.seconds)[0];
  if(mode==='travel'&&fewest?.unknown){useful.splice(useful.indexOf(fewest),1);useful.unshift(fewest);}
  const selected=[], signatures=new Set();
  const noShip=useful.find(r=>!r.shipCount);
  if(noShip&&useful.indexOf(noShip)>2){useful.splice(useful.indexOf(noShip),1);useful.splice(2,0,noShip);}
  for(const route of useful){
    const signature=route.transit.length?route.steps.filter(s=>s.portal.travel).map(s=>pathEdgeKey(s.from.source_id,s.portal)).join('|'):'walking';
    if(signatures.has(signature))continue;
    signatures.add(signature);selected.push(route);
    if(selected.length===3)break;
  }
  return selected;
}
