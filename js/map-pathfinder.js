import { normalizeMapSearch, isExactMapMatch, compareExactMaps } from "./map-search.js";
import { markName, searchMaps } from "./map-quick-search.js";
import { playerPortals, hasDirectionalFloors } from "./map-portals.js";
import { mapRegionIcon } from "./map-region-icon.js";
import { mountRouteGuide } from "./map-route-view.js";
import { getSupabase } from "./supabase-client.js";
import { escapeHtml, formatCount } from "./format.js";
import { catalogError } from "./catalog.js";
import { PATH_ITEMS, shipLabel, routeMapLabel, routeFareLabel, routeReason, routeReasonBadge } from "./map-path-summary.js";
import { travelPathOptions } from "./map-travel.js";
import { isHiddenPortal } from "./map-portal-art.js";

let cached = null, loading = null;
// 원본 이미지·몬스터는 읽지 않고, 맵 검색 화면에서 길찾기용 이름과 연결만 받는다.
export async function loadMapGraph() {
  if (cached && Date.now() - cached.time < 30_000) return cached.rows;
  if (loading) return loading;
  loading = (async () => {
    const client = await getSupabase(), rows = [];
    let withReturn = true;
    for (let offset = 0;; offset += 1000) {
      // return_map(마을 귀환 주문서 도착 마을)은 sql/119 이후에만 있다. 없으면 빼고 다시 읽는다.
      let result = await client.from("catalog_maps").select(withReturn ? "source_id,name,street_name,portals,return_map" : "source_id,name,street_name,portals")
        .order("source_id", { ascending: true }).range(offset, offset + 999);
      if (result.error && withReturn && /42703|return_map/.test(`${result.error.code} ${result.error.message}`)) { withReturn = false; offset -= 1000; continue; }
      if (result.error) throw result.error;
      rows.push(...(result.data ?? []).map(m => ({ ...m, portals: playerPortals(m.portals) })));
      if ((result.data?.length ?? 0) < 1000) break;
    }
    cached = { rows, time: Date.now() }; return rows;
  })();
  try { return await loading; } finally { loading = null; }
}
const label = m => m.street_name && m.street_name !== m.name ? `${m.name} · ${m.street_name}` : m.name;
const normalize = normalizeMapSearch;

export async function mountMapPathfinder(body, output, from = null) {
  let maps = [];
  const selected = { from: null, to: null };
  body.innerHTML = `<form class="map-path-form"><div class="map-path-pickers">${["from", "to"].map((key, i) => `<div class="map-path-picker"><label for="map-path-${key}">${i ? "도착지" : "출발지"}<span class="map-path-selected-icon" data-path-selected-icon="${key}"></span></label><input id="map-path-${key}" data-path-input="${key}" placeholder="맵 이름·지역 검색" autocomplete="off" maxlength="100" aria-controls="map-path-results-${key}"/><div class="map-path-matches" id="map-path-results-${key}" data-path-matches="${key}"></div></div>${i ? "" : `<button class="mo-ghost map-path-swap" type="button" data-path-swap aria-label="출발지와 목적지 교환">⇄</button>`}`).join("")}<button type="submit" class="catalog-pill-button map-path-submit">길찾기 →</button></div><div data-path-floor hidden><label class="field">갈림길 출발 층<select data-path-start-zone><option value="1">아래층 (층을 모를 때)</option><option value="0">위층</option></select></label></div><details class="map-path-settings"><summary>이동 옵션</summary><div class="map-path-options"><label>경로 기준<select data-path-mode><option value="travel">배·학 시간 우선 (보행·대기 제외)</option><option value="hops">이동 횟수 우선</option></select></label><fieldset><legend>보유한 준비물</legend><label><input type="checkbox" data-path-seed/> 마법의 씨앗</label><label><input type="checkbox" data-path-tower-scroll/> 마법석 활성화 주문서</label><label><input type="checkbox" data-path-victoria-scroll/> 빅토리아 마을 귀환 주문서 (에레브에서)</label></fieldset></div><label class="map-path-condition"><input type="checkbox" data-path-paid checked/> 씨앗·주문서 구매 경로도 비교</label><label class="map-path-condition"><input type="checkbox" data-path-conditional/> 진행 조건 포탈 포함</label></details></form>`;
  output.hidden = true;
  body.querySelectorAll('input,select,button').forEach(el => el.disabled = true);
  body.setAttribute('aria-busy','true');
  try { maps = await loadMapGraph(); }
  catch(error) {
    if(body.isConnected) { output.hidden=false; output.textContent=`${catalogError(error)} 페이지를 새로고침해 다시 시도해 주세요.`;body.removeAttribute('aria-busy'); }
    return;
  }
  if(!body.isConnected || !output.isConnected)return;
  selected.from = maps.find(m=>String(m.source_id)===String(from)) ?? null;
  body.querySelectorAll('input,select,button').forEach(el=>el.disabled=false);
  body.removeAttribute('aria-busy');
  const browse=body.closest('.map-page').querySelector('[data-map-browse]');
  const clearResult = () => { output.replaceChildren();output.hidden=true;if(browse)browse.hidden=false; };
  body.closest('.map-page').querySelector('[data-map-search]')?.addEventListener('input',clearResult);
  body.closest('.map-page').querySelector('[data-map-refresh]')?.addEventListener('click',clearResult);
  const page=body.closest('.map-page');
  const closeMatches=()=>{body.querySelectorAll('[data-path-matches]').forEach(el=>el.replaceChildren());body.querySelectorAll('.map-path-picker').forEach(el=>el.classList.remove('is-open'));};
  page.addEventListener('click',event=>{
    if(!body.querySelector('.map-path-picker.is-open'))return;
    if(event.target.closest('.map-path-picker.is-open'))return;
    event.preventDefault();event.stopImmediatePropagation();closeMatches();
  },true);
  function setSelected(key, map) {
    closeMatches();
    selected[key] = map;
    if (key === "from") {
      body.querySelector("[data-path-floor]").hidden = !map || !hasDirectionalFloors(map.source_id);
      body.querySelector("[data-path-start-zone]").value = "1";
    }
    const input = body.querySelector(`[data-path-input="${key}"]`);
    body.querySelector(`[data-path-selected-icon="${key}"]`).innerHTML = map ? mapRegionIcon(map.street_name, map.source_id) : "";
    input.value = map ? label(map) : ""; input.classList.toggle("is-chosen", !!map);
    body.querySelector(`[data-path-matches="${key}"]`).replaceChildren(); clearResult();
  }
  for (const key of ["from", "to"]) {
    setSelected(key, selected[key]);
    const input = body.querySelector(`[data-path-input="${key}"]`), matches = body.querySelector(`[data-path-matches="${key}"]`);
    matches.addEventListener('pointerdown',event=>event.stopPropagation());
    matches.addEventListener('click',event=>event.stopPropagation());
    input.addEventListener('focus',()=>{body.querySelectorAll('.map-path-picker').forEach(picker=>{if(!picker.contains(input)){picker.classList.remove('is-open');picker.querySelector('[data-path-matches]').replaceChildren();}});});
    input.addEventListener('keydown', event => {
      // 한글 조합 확정 Enter가 선택·탐색까지 실행되지 않게 합니다.
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') { closeMatches(); event.preventDefault(); event.stopPropagation(); return; }
      if (event.key !== 'Enter') return;
      event.preventDefault(); event.stopPropagation();
      if (!selected[key]) {
        const query = normalize(input.value);
        const exact = maps.filter(map => isExactMapMatch(map,query) || (!!query && normalize(label(map))===query));
        // 똑같은 이름이 없으면 목록 맨 위(줄임말로 찾은 맵 포함)를 고릅니다.
        const top = !exact.length && body.querySelector(`[data-path-matches="${key}"] [data-path-pick]`);
        if (top) top.click();
        // 같은 이름의 맵이 여러 개면 임의로 고르지 않고 목록에서 선택합니다.
        else if (exact.length !== 1) {
          output.hidden = false;
          output.textContent = exact.length > 1 ? '같은 이름의 맵이 여러 곳이에요. 지역을 확인하고 선택해 주세요.' : '검색 결과에서 정확한 맵을 선택해 주세요.';
          return;
        } else setSelected(key, exact[0]);
      }
      closeMatches();
      if (key === 'from') body.querySelector('[data-path-input="to"]').focus();
      else if (selected.from) body.querySelector('form').requestSubmit();
      else body.querySelector('[data-path-input="from"]').focus();
    });
    input.addEventListener("input", () => {
      body.querySelector(`[data-path-selected-icon="${key}"]`).replaceChildren();
      selected[key] = null; input.classList.remove("is-chosen"); clearResult();
      if (key === "from") body.querySelector("[data-path-floor]").hidden = true;
      const q = normalize(input.value);
      if (!q) { matches.replaceChildren();input.closest(".map-path-picker").classList.remove("is-open"); return; }
      input.closest(".map-path-picker").classList.add("is-open");
      // 줄임말 검색(망2 → 망각의 길2, js/map-quick-search.js). "퀸스로드 : 에레브"처럼 접두사를 뺀 이름이 똑같은 맵도 맨 앞.
      const found = searchMaps(maps, input.value, 40).map((item, i) => ({ ...item, i }))
        .sort((a, b) => compareExactMaps(a.map,b.map,q) || a.i - b.i).slice(0, 8);
      const marked = ({ map, match }) => markName(map.name, match.positions).map(part => part.hit ? `<mark>${escapeHtml(part.char)}</mark>` : escapeHtml(part.char)).join("");
      matches.innerHTML = found.length ? found.map(({ map: m, match }) => `<button type="button" data-path-pick="${escapeHtml(String(m.source_id))}">${mapRegionIcon(m.street_name,m.source_id)}<span class="map-path-match-copy"><b>${marked({ map: m, match })}</b><small>${escapeHtml(m.street_name ?? "지역 미제공")}</small></span></button>`).join("") : `<p>일치하는 맵이 없어요.</p>`;
      matches.querySelectorAll("[data-path-pick]").forEach(button => button.onclick = event => { event.preventDefault();event.stopPropagation();setSelected(key, maps.find(m => String(m.source_id) === button.dataset.pathPick)); input.focus(); });
    });
  }
  body.querySelector("[data-path-swap]").onclick = () => { const old = selected.from; setSelected("from", selected.to); setSelected("to", old); };
  body.querySelectorAll("select, input[type=checkbox]").forEach(input => input.onchange = clearResult);
  body.querySelector("form").onsubmit = event => {
    event.preventDefault();
    closeMatches();
    output.hidden=false;
    for (const key of ["from", "to"]) if (!selected[key]) { output.textContent = `${key === "from" ? "출발지" : "도착지"} 검색 결과에서 맵을 선택해 주세요.`; body.querySelector(`[data-path-input="${key}"]`).focus(); return; }
    const mode=body.querySelector('[data-path-mode]').value;
    const routes = travelPathOptions(maps,selected.from.source_id,selected.to.source_id,{seed:body.querySelector('[data-path-seed]').checked,towerScroll:body.querySelector('[data-path-tower-scroll]').checked,victoriaScroll:body.querySelector('[data-path-victoria-scroll]').checked,includePaid:body.querySelector('[data-path-paid]').checked,mode,startZone:Number(body.querySelector("[data-path-start-zone]").value),includeConditional:body.querySelector('[data-path-conditional]').checked});
    if(browse)browse.hidden=true;
    const back=`<button type="button" class="mo-ghost" data-path-back>← 맵 목록 보기</button>`;
    const finish=()=>{output.querySelector('[data-path-back]').onclick=clearResult;};
    if(!routes.length){output.innerHTML=`${back}<p>등록된 연결로 경로를 찾지 못했어요. 진행 조건 포탈과 준비물 선택을 확인해 주세요. 연결 누락 또는 별도 이동 수단이 필요한 구간일 수 있어요.</p>`;finish();return;}
    if(!routes[0].steps.length){output.innerHTML=`${back}<p>출발지와 목적지가 같아요. 이미 도착했습니다!</p>`;finish();return;}
    output.innerHTML=`<div class="map-path-result-head"><div><h2>추천 경로와 다른 선택</h2><p class="hint">배 탑승시간 기준 · 도보·대기 제외</p></div>${back}</div><div class="map-path-choices">${routes.map((route,index)=>{
      const names=route.steps.filter(s=>s.portal.travel).map(s=>s.portal.travel.label);
      const via=route.steps.filter(s=>s.portal.travel).slice(0,-1).map(s=>s.to.name);
      const shortVia=via.map(name=>name.split(':').at(-1).trim());
      // 배가 아닌 교통편(택시·학·귀환서 등)을 쓰면 제목에 이름을 보여 준다(2026-12-15).
      const rides=[...new Set(route.steps.map(s=>({taxi:'택시',crane:'학',dolphin:'돌고래',subway:'지하철',return:'마을 귀환서'})[s.portal.travel?.kind]).filter(Boolean))];
      const title=shortVia.length&&route.shipCount?`${shortVia.join(' · ')} 경유`:route.required.length?'씨앗·주문서 지름길':route.shipCount?'배 직행':rides.length?`${rides.join(' · ')} 이용`:'걸어서 이동';
      const explanation=routeReason(route,routes);
      const shortItems={seed:'씨앗',towerScroll:'마법석 주문서',victoriaScroll:'빅토리아 귀환서'};
      const unknownCost=route.feeUnknown?(route.required.includes('victoriaScroll')?'+ 귀환서 비용 별도':route.required.includes('towerScroll')?'+ 마법석 주문서 비용 별도':'+ 추가 요금 미확인'):'';
      return `<article class="map-path-choice${index===0?' is-recommended':''}"><div class="map-path-choice-top"><span class="map-path-rank">${String(index+1).padStart(2,'0')}</span><span class="ym-badge">${index===0?'추천':`대안 ${index}`}</span></div><h3 title="${escapeHtml(title)}">${escapeHtml(title)}</h3><div class="map-path-reason-chip" title="${escapeHtml(explanation.reason)}">${escapeHtml(routeReasonBadge(route,routes))}</div><dl class="map-path-stats"><div><dt>배 시간</dt><dd>${escapeHtml(shipLabel(route))}</dd></div><div><dt>거치는 맵</dt><dd><b data-route-map-count>${route.hops+1}</b><small>개 맵</small></dd></div><div class="map-path-cost-stat"><dt>${route.feeUnknown?'확인된 요금':'이동 요금'}</dt><dd>${route.feeUnknown&&route.fee===0n?'미확인':`${escapeHtml(formatCount(route.fee))}<small>메소</small>`}</dd></div></dl>${unknownCost?`<p class="map-path-cost-note">${escapeHtml(unknownCost)}</p>`:''}${route.required.length?`<div class="map-path-items">${route.needs.length?'<span>준비 필요</span>':'<span>사용</span>'}${route.required.map(key=>`<b title="${escapeHtml(PATH_ITEMS[key])}">${escapeHtml(shortItems[key])}</b>`).join('')}</div>`:''}${route.unknown?'<p class="map-path-cost-note">일부 이동 시간 미확인</p>':''}<button type="button" class="catalog-pill-button map-path-choose" data-choose-route="${index}" aria-pressed="false">경로 보기 →</button></article>`;
    }).join('')}</div><section class="map-route-guide" data-route-guide><p class="hint">경로를 고르면 아래에 지도와 포탈이 표시돼요.</p></section>`;
    output.querySelectorAll('[data-choose-route]').forEach(button=>button.onclick=()=>{
      output.querySelectorAll('[data-choose-route]').forEach(other=>{const on=other===button;other.setAttribute('aria-pressed',String(on));other.textContent=on?'보고 있는 경로 ✓':'경로 보기 →';other.closest('.map-path-choice').classList.toggle('is-selected',on);});
      const previous=output.querySelector('[data-route-guide]'),guide=previous.cloneNode(false);previous.replaceWith(guide);
      void mountRouteGuide(guide,routes[Number(button.dataset.chooseRoute)],selected.from);
    });
    finish();

  };
  if(selected.from)body.querySelector(`[data-path-input="to"]`).focus();
}
