import { mapPathOptions, pathEdgeKey } from './map-path.js';
// 사용자 확인 규칙(2026-12-07). 마을 간 교통은 승강장/NPC까지 걷는 시간을 포함하지 않는다.
export const TRAVEL_ROUTES = [
  {a:101000000,b:200000000,label:'엘리니아 ↔ 오르비스 정기선',kind:'ship',seconds:600,interval:15},
  {a:200000000,b:220000000,label:'오르비스 ↔ 루디브리엄 정기선',kind:'ship',seconds:300,interval:10},
  {a:200000000,b:240000000,label:'오르비스 ↔ 리프레 정기선',kind:'ship',seconds:300,interval:10},
  {a:200000000,b:260000000,label:'오르비스 ↔ 아리안트 정기선',kind:'ship',seconds:300,interval:10},
  {a:200000000,b:250000000,label:'학',kind:'crane',seconds:60},
  // 무릉 쪽 학은 무릉 사원(250000100)에 있다(맵 NPC 자리 [실측]). 무릉 마을과는 포탈로 이어진다.
  {a:250000100,b:251000000,label:'학',kind:'crane',seconds:0,npc:{250000100:{id:2090005,name:'학'},251000000:{id:2090005,name:'학'}}},
  {a:230000000,b:251000000,label:'돌고래',kind:'dolphin',seconds:0,npc:{230000000:{id:2060009,name:'돌고래'}}},
  {a:101000000,b:130000000,label:'엘리니아 ↔ 에레브 배',kind:'ship',seconds:120},
  {a:101000000,b:310000000,label:'엘리니아 ↔ 에델슈타인 배',kind:'ship',seconds:120},
  {a:310000000,b:200000000,label:'에델슈타인 → 오르비스 배',kind:'ship',seconds:260,oneWay:true},
  {a:130000000,b:200000000,label:'에레브 ↔ 오르비스 배',kind:'ship',seconds:240},
  {a:101010000,b:240010100,label:'마법의 씨앗',kind:'seed',seconds:0,requires:'seed'},
  {a:200080200,b:200082100,label:'마법석 활성화 주문서',kind:'scroll',seconds:0,requires:'towerScroll'},
  {a:222020200,b:222020100,label:'헬리오스탑 엘리베이터',kind:'elevator',seconds:null},
  // 사용자 확인 규칙(2026-12-15 [진술]): NLC 택시는 공짜·즉시·무제한 왕복, 커닝시티 ↔ 뉴리프시티 지하철은 매 10분 출발·1분 이동·5,000메소.
  // npc: 출발 맵마다 말을 걸어 타는 NPC(맵 NPC 자리로 위치를 보여 준다). 지하철은 마을이 아니라 역끼리 잇는다. 커닝 쪽은 매표소의 벨을 눌러 탄다(2026-12-18 사용자 정정 [진술], 예전: 개찰구).
  {a:600000000,b:682000000,label:'NLC 택시',kind:'taxi',seconds:0,free:true,npc:{600000000:{id:9201056,name:'NLC 택시'},682000000:{id:9201056,name:'NLC 택시'}}},
  {a:103000100,b:600010001,label:'커닝시티 ↔ 뉴리프시티 지하철',kind:'subway',seconds:60,interval:10,npc:{103000100:{id:9201057,name:'벨'},600010001:{id:9201068,name:'NLC 개찰구'}}},
];
// 빅토리아 중형택시(2026-12-15 사용자 요청: 빅토리아에서는 최대한 택시로). 마을마다 택시 NPC 가 지도에 있다 [실측].
// 여섯 마을끼리 서로 갈 수 있다고 본다 [추정 — 원본 대화 스크립트 미확인]. 요금은 사용자 결정으로 미확인.
const VICTORIA_TAXI = {104000000:1012000, 100000000:1012000, 102000000:1022001, 101000000:1032000, 103000000:1052016, 120000000:1092014};
const taxiTowns = Object.keys(VICTORIA_TAXI).map(Number);
for (const [i, a] of taxiTowns.entries()) for (const b of taxiTowns.slice(i + 1))
  TRAVEL_ROUTES.push({a, b, label:'빅토리아 중형택시', kind:'taxi', seconds:0,
    npc:{[a]:{id:VICTORIA_TAXI[a], name:'중형택시'}, [b]:{id:VICTORIA_TAXI[b], name:'중형택시'}}});
function travelFare(route,from,to){
  if(route.kind==='seed')return 30000;
  if(route.kind==='taxi')return route.free?0:null;
  if(route.kind==='subway')return 5000; // 2026-12-15 사용자 확인 [진술]
  if(route.kind==='crane'&&route.seconds===60)return 1000;
  if(route.kind!=='ship')return null;
  if(from===101000000&&to===310000000 || from===310000000&&to===200000000)return 800;
  if(from===101000000&&to===130000000)return 1000;
  if(route.a===130000000&&route.b===200000000)return 1000;
  return 6000;
}
export function travelGraph(maps,{seed=false,towerScroll=false,victoriaScroll=false}={}){
  const ids=new Set(maps.map(m=>Number(m.source_id))),extra=new Map();
  const push=(from,edge)=>{if(!ids.has(from)||!ids.has(edge.to))return;if(!extra.has(from))extra.set(from,[]);extra.get(from).push(edge);};
  for(const route of TRAVEL_ROUTES){
    if(route.requires==='seed'&&!seed||route.requires==='towerScroll'&&!towerScroll)continue;
    for(const [from,to]of(route.oneWay?[[route.a,route.b]]:[[route.a,route.b],[route.b,route.a]])){
      const meso=travelFare(route,from,to);
      push(from,{to,n:route.label,travel:{...route,seconds:from===101000000&&to===310000000?140:route.seconds,meso},v:true});
    }
  }
  // 에레브에서만 빅토리아 마을 주문서 사용 가능. 반대 방향은 만들지 않는다.
  if(victoriaScroll)for(const to of[100000000,101000000,102000000,103000000,104000000,105040300,120000000])push(130000000,{to,n:'빅토리아 마을 귀환 주문서',travel:{kind:'scroll',seconds:0,meso:null,requires:'victoriaScroll',label:'빅토리아 마을 귀환 주문서'},v:true});
  // 마을 귀환 주문서: 맵마다 정해진 귀환 마을로 바로 간다(sql/119 return_map). 사용자 결정으로 무료·늘 사용 가능(2026-12-15).
  for(const m of maps){const back=Number(m.return_map);if(back&&back!==Number(m.source_id))push(Number(m.source_id),{to:back,n:'마을 귀환 주문서',travel:{kind:'return',label:'마을 귀환 주문서',seconds:0,meso:0},v:true});}
  return maps.map(m=>({...m,portals:[...(m.portals??[]).filter(p=>{
    const pair=[Number(m.source_id),Number(p.to)].sort((a,b)=>a-b).join(':');
    // 원문에 일반 포탈처럼 기록된 씨앗·엘리베이터를 무료 도보로 우회하지 않게 한다.
    return pair!=='101010000:240010100'&&pair!=='222020100:222020200';
  }),...(extra.get(Number(m.source_id))??[])]}));
}
export function travelTimeLabel(travel){
  if(travel.seconds==null)return '이동 시간 미확인';
  if(travel.seconds===0)return '즉시 이동';
  return `${travelDurationLabel(travel.seconds)} 이동`;
}
export function travelScheduleLabel(travel){
  const times=travel.interval?Array.from({length:60/travel.interval},(_,i)=>String(i*travel.interval).padStart(2,'0')).join('·'):'';
  // 지하철 탑승·마감 시각은 확인 전이라 출발 시각만 적는다.
  if(travel.interval&&travel.kind==='subway')return `매시 ${times}분 출발`;
  if(travel.interval)return `매시 ${times}분 출발 · 5분 전 탑승 · 1분 전 마감`;
  return travel.kind==='ship'?'출발 대기 시간 미확인':'';
}

// 보유한 준비물 경로와, 구매가 필요하다고 명시한 유료 대안을 함께 비교한다.
export function travelPathOptions(maps,from,to,{includePaid=true,...options}={}){
  const base=mapPathOptions(travelGraph(maps,options),from,to,options);
  const paid=includePaid?mapPathOptions(travelGraph(maps,{...options,seed:true,towerScroll:true,victoriaScroll:true}),from,to,options):[];
  const all=[],seen=new Set();
  for(const route of [...base,...paid]){
    const key=JSON.stringify(route.steps.map(s=>pathEdgeKey(s.from.source_id,s.portal)));
    if(seen.has(key))continue;seen.add(key);
    const required=[...new Set(route.steps.map(s=>s.portal.travel?.requires).filter(Boolean))];
    all.push({...route,required,needs:required.filter(key=>!options[key])});
  }
  const useful=all.filter(a=>!all.some(b=>a!==b&&['hops','walking','seconds','unknown','fee','feeUnknown'].every(k=>b[k]<=a[k])&&['hops','walking','seconds','unknown','fee','feeUnknown'].some(k=>b[k]<a[k])));
  useful.sort((a,b)=>options.mode==='hops'?a.hops-b.hops||a.unknown-b.unknown||a.seconds-b.seconds:a.unknown-b.unknown||a.seconds-b.seconds||a.hops-b.hops);
  const fewest=[...useful].sort((a,b)=>a.hops-b.hops||a.unknown-b.unknown||a.seconds-b.seconds)[0];
  if(options.mode!=='hops'&&fewest?.unknown){useful.splice(useful.indexOf(fewest),1);useful.unshift(fewest);}
  const result=[],add=r=>{if(r&&!result.includes(r))result.push(r);};
  add(useful[0]);add(fewest);add(useful.find(r=>!r.shipCount));add(useful.find(r=>r.required.length));
  for(const route of useful){if(result.length>=4)break;add(route);}
  return result.slice(0,4);
}

export function travelDurationLabel(seconds){
  const minutes=Math.floor(seconds/60),rest=seconds%60;
  return [minutes?`${minutes}분`:'',rest?`${rest}초`:''].filter(Boolean).join(' ')||'0분';
}

// 씨앗은 실제 지도에 등록된 양쪽 스크립트 포탈 좌표만 사용한다.
export function seedPortalLocation(from, to, portals) {
  if (![`${101010000}:${240010100}`,`${240010100}:${101010000}`].includes(`${Number(from)}:${Number(to)}`)) return null;
  const matches=(portals??[]).filter(p=>Number(p.to)===Number(to)&&!p.u&&Number.isFinite(p.x)&&Number.isFinite(p.y));
  return matches.length===1 ? matches[0] : null;
}
