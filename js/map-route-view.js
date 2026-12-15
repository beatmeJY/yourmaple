import { portalMarkerHtml } from "./map-portal-marker.js";
import { playerPortals } from "./map-portals.js";
import { mapPoint } from "./map-coordinates.js";
import { mapRegionIcon } from "./map-region-icon.js";
import { catalogRpc } from './catalog-api.js';
import { catalogError } from './catalog.js';
import { escapeHtml, formatCount } from './format.js';
import { travelTimeLabel, travelScheduleLabel, seedPortalLocation } from './map-travel.js';

// 받침이 있으면 "을", 없으면 "를"(개찰구를·학을). 한글로 끝나지 않으면 "을(를)".
const withObject = name => {
  const code = String(name).charCodeAt(String(name).length - 1) - 0xac00;
  return code >= 0 && code <= 11171 ? `${name}${code % 28 ? '을' : '를'}` : `${name}을(를)`;
};
const version = v => /^[a-z]{3}\/\d{1,4}(?:\.\d{1,3})?$/.test(String(v??'')) ? v : '';
const frameOf = (render,minimap,mini) => !mini && render?.w>0 && render?.h>0 ? {w:render.w,h:render.h,x:render.ox,y:render.oy}
  : mini && minimap?.w>0 && minimap?.h>0 ? {w:minimap.w,h:minimap.h,x:-minimap.cx,y:-minimap.cy}:null;
export function routePortalPosition(frame,portal) {
  if (!portal || portal.travel || portal.u) return null;
  const point = mapPoint(frame, portal.x, portal.y);
  return point ? {x: point.left, y: point.top} : null;
}

// 선택한 경로의 맵만 최대3개씩 조회한다. 이미지는 lazy 로딩하며 경로 변경 뒤 응답은 버린다.
// 그림이 낮은 맵(마을 등)은 위쪽 이름표가 잘린다. 잘리는 만큼만 그림 위에 자리를 둔다(2026-12-09).
function fitPinTags(slot){
  const frame=slot.querySelector('.map-route-image-frame');
  if(!frame)return;
  frame.style.marginTop='0px';
  const top=frame.getBoundingClientRect().top;
  const highest=Math.min(top,...[...frame.querySelectorAll('.map-location-pin > b')].map(b=>b.getBoundingClientRect().top));
  frame.style.marginTop=`${Math.ceil(top-highest)+(top>highest?6:0)}px`;
}
export async function mountRouteGuide(host,route,start) {
  const nodes=[start,...route.steps.map(s=>s.to)];
  host.innerHTML=`<header class="map-route-guide-head"><h3>이동 순서대로 맵 보기</h3><p class="hint">청록색은 들어온 곳, 금색은 다음에 탈 포탈이에요. 첫 맵은 ▶ 출발, 마지막 맵은 ★ 도착으로 크게 표시해요.</p></header><div class="map-route-chain">${nodes.map((m,i)=>{
    const portal=route.steps[i]?.portal,next=route.steps[i]?.to;
    return `<section class="map-route-stop${i===0?' is-start':i===nodes.length-1?' is-goal':''}" data-route-stop="${i}"><header><span class="map-path-dot" aria-label="${i+1}번째 맵">${String(i+1).padStart(2,'0')}</span><div>${i===0||i===nodes.length-1?`<span class="map-route-endpoint ${i===0?'is-start':'is-goal'}">${i===0?'▶ 출발':'★ 목적지'}</span>`:''}<h4><a href="/maps/${encodeURIComponent(String(m.source_id))}/">${escapeHtml(m.name)} ↗</a></h4><small class="map-route-region">${mapRegionIcon(m.street_name,m.source_id)}${escapeHtml(m.street_name??'')}</small></div></header><div class="map-route-picture" data-route-picture><p class="hint">맵을 불러오는 중입니다.</p></div>${portal?`<div class="map-route-instruction"><strong data-route-instruction>${portal.travel?escapeHtml(portal.n):'금색으로 표시한 포탈로 이동'} → ${escapeHtml(next.name)}</strong><span>${portal.travel?escapeHtml([travelTimeLabel(portal.travel),travelScheduleLabel(portal.travel),portal.travel.meso==null?'요금 미확인':String(portal.travel.meso)==='0'?'무료':`${formatCount(BigInt(portal.travel.meso))} 메소`].filter(Boolean).join(' · ')):`${escapeHtml(portal.n||'포탈')}${portal.c?' · 진행 조건 확인':''}${portal.u?' · 위치 미확인':''}`}</span></div>`:`<p class="map-route-arrived">목적지에 도착했습니다.</p>`}</section>${i<nodes.length-1?'<div class="map-route-connector" aria-hidden="true">↓</div>':''}`;
  }).join('')}</div>`;
  let index=0;
  async function worker(){
    while(host.isConnected && index<nodes.length){
      const i=index++,node=nodes[i],slot=host.querySelector(`[data-route-stop="${i}"] [data-route-picture]`);
      let result;try{result=await catalogRpc('catalog_map_detail',{p_source_id:Number(node.source_id)});}catch(error){result={error};}
      if(!slot.isConnected)return;
      if(result.error||!result.data?.map){slot.innerHTML=`<p class="hint">${escapeHtml(result.error?catalogError(result.error):'맵 정보를 찾을 수 없어요.')}</p>`;continue;}
      const {render:art,minimap,map}=result.data,planned=route.steps[i]?.portal;
      const portal=planned&&!planned.travel?playerPortals(result.data.portals??[]).find(p=>p.n===planned.n&&String(p.to)===String(planned.to))??{...planned,u:'unverified'}:planned;
      let entryPortal = null;
      const previous = route.steps[i-1];
      if (previous?.portal.travel?.kind==='seed') {
        entryPortal=seedPortalLocation(node.source_id,previous.from.source_id,result.data.portals);
      } else if (previous && !previous.portal.travel) {
        let source;
        try { source = await catalogRpc('catalog_map_detail', {p_source_id:Number(previous.from.source_id)}); } catch { source = {}; }
        if (!slot.isConnected) return;
        const incoming = source.data?.portals?.find(p => p.n===previous.portal.n && String(p.to)===String(node.source_id));
        if (incoming?.tp) entryPortal = result.data.portals?.find(p => p.n===incoming.tp) ?? null;
      }
      const seedLocation=portal?.travel?.kind==='seed'?seedPortalLocation(node.source_id,portal.to,result.data.portals):null;
      // 교통편을 태워 주는 NPC 가 이 맵에 있으면 그 자리를 금색으로 보여 주고 "눌러서 이동"으로 안내한다(2026-12-15 사용자 요청).
      const rideNpc=portal?.travel?.npc?.[String(node.source_id)];
      const rideSpot=rideNpc?(result.data.npcs??[]).find(n=>Number(n.id)===Number(rideNpc.id)&&Number.isFinite(n.x)&&Number.isFinite(n.y)):null;
      let mini=!version(art?.v),fallback=false;
      const render=()=>{
        const v=mini?version(minimap?.v):version(art?.v),frame=frameOf(art,minimap,mini);
        if(!v){slot.innerHTML='<p class="hint">맵 이미지가 없습니다. 위 지도 링크와 이동 안내를 이용해 주세요.</p>';return;}
        const npcPoint=rideSpot?mapPoint(frame,rideSpot.x,rideSpot.y):null;
        const npcPosition=npcPoint?{x:npcPoint.left,y:npcPoint.top}:null;
        const position=npcPosition??routePortalPosition(frame,seedLocation??portal);
        const entryPosition=routePortalPosition(frame,entryPortal);
        const shared=position && entryPosition && position.x===entryPosition.x && position.y===entryPosition.y;
        const markers=shared ? portalMarkerHtml(position,'both') : portalMarkerHtml(entryPosition,'entry',i===nodes.length-1?'goal':'')+portalMarkerHtml(position,'next',i===0?'start':'',npcPosition?`${rideNpc.name} 클릭`:'');
        slot.innerHTML=`<div class="map-route-image-frame"><img class="map-route-map-image" data-route-map src="https://maplestory.io/api/${v}/map/${encodeURIComponent(String(map.source_id))}/${mini?'minimap':'render/900'}" alt="${escapeHtml(node.name)} 맵" width="${frame?.w??1200}" height="${frame?.h??600}" loading="lazy" decoding="async"/>${markers}</div><p class="hint" data-route-image-note>${portal?.travel?.kind==='seed'?(position?'마법의 씨앗을 사용하는 포탈이에요.':'씨앗 포탈의 정확한 위치는 확인 중이에요.'):portal?.travel?.kind==='return'?'이 맵 어디서든 마을 귀환 주문서를 쓰면 돼요.':portal?.travel&&npcPosition?`금색으로 표시한 ${escapeHtml(withObject(rideNpc.name))} 눌러 이동해요.`:portal?.travel?'교통수단 탑승 위치 좌표는 아직 등록되지 않았어요. 선착장·NPC 또는 안내된 이동 수단을 이용해 주세요.':portal&&!position?'이 포탈의 정확한 위치는 확인 중이에요. 이동 안내와 지도 링크를 확인해 주세요.':mini?'전체 그림 대신 미니맵으로 표시했어요.':''}</p>`;
        const instruction=slot.closest('[data-route-stop]').querySelector('[data-route-instruction]');
        if(instruction&&portal&&(!portal.travel||seedLocation))instruction.textContent=`${position?'금색으로 표시한 포탈':'위치 확인 중인 포탈'}로 이동 → ${route.steps[i].to.name}`;
        else if(instruction&&npcPosition)instruction.textContent=`${withObject(rideNpc.name)} 눌러 이동 → ${route.steps[i].to.name}`;
        const image=slot.querySelector('[data-route-map]');
        image.onload=()=>{
          if(!image.isConnected||!frame)return;
          fitPinTags(slot);
          if(Math.abs((image.naturalWidth/image.naturalHeight)/(frame.w/frame.h)-1)>.02){
            slot.querySelectorAll('.map-location-pin').forEach(pin=>pin.remove());
            if(instruction&&portal&&(!portal.travel||seedLocation))instruction.textContent=`포탈로 이동 → ${route.steps[i].to.name}`;
            slot.querySelector('[data-route-image-note]').textContent='그림과 좌표 기준이 달라 포탈 표시를 숨겼어요. 지도 링크와 이동 안내를 확인해 주세요.';
          }
        };
        image.onerror=()=>{
          if(!image.isConnected)return;
          if(!mini&&!fallback&&version(minimap?.v)){mini=true;fallback=true;render();}
          else slot.innerHTML='<p class="hint">맵 그림을 불러오지 못했어요. 지도 링크와 이동 안내를 이용해 주세요.</p>';
        };
      };
      render();
      if(typeof ResizeObserver==='function'){const watch=new ResizeObserver(()=>{if(!slot.isConnected)watch.disconnect();else fitPinTags(slot);});watch.observe(slot.closest('[data-route-stop]'));}
    }
  }
  await Promise.all(Array.from({length:Math.min(3,nodes.length)},worker));
}
