// NPC 정보(2026-12-09 사용자 우선순위 1번, sql/102): 목록(이름·맵·지역으로 찾기)과 상세(서 있는 맵·시작/완료 퀘스트).
// 맵 상세에서는 같은 NPC가 맵 그림 위에 서 있고, 여기서 "맵에서 보기"를 누르면 그 NPC를 가운데에 띄운다(?npc=번호).
import { catalogError } from "../catalog.js";
import { catalogRpc, clearCatalogCache } from "../catalog-api.js";
import { catalogImage, mountCatalogImageFallback } from "../catalog-image.js";
import { escapeHtml, formatCount } from "../format.js";
import { mapPoint } from "../map-coordinates.js";
import { mapRegionIcon, mountMapRegionIcons } from "../map-region-icon.js";
import { npcHref, npcImage } from "../npc-image.js";
import { npcSlugFromPath } from "../route-url.js";
import { sfx } from "../effects.js";

const PAGE = 24;
const API = "https://maplestory.io/api";
const safeVersion = v => /^[a-z]{3}\/\d{1,4}$/.test(String(v ?? "")) ? v : "";
const initial = name => `<b>${escapeHtml([...(name ?? "?")][0] ?? "?")}</b>`;
const mapHref = (map, npcId) => `/maps/${encodeURIComponent(String(map.source_id))}/${npcId ? `?npc=${encodeURIComponent(String(npcId))}` : ""}`;

// 맵 미니맵 그림(맵 정보 화면과 같은 순서: 맵 버전 → gms/83 → kms/284).
function minimapImage(sourceId, version, size = 160) {
  const id = encodeURIComponent(String(sourceId));
  const urls = [...new Set([safeVersion(version), "gms/83", "kms/284"].filter(Boolean))].map(v => `${API}/${v}/map/${id}/minimap`);
  return catalogImage(urls[0], "npc-place-image", size).replace("<img data-catalog-image", `<img data-catalog-image data-alts="${urls.slice(1).join(" ")}"`);
}

export async function render(root) {
  mountCatalogImageFallback(root);
  mountMapRegionIcons(root);
  const slug = npcSlugFromPath(location.pathname);
  if (slug) return renderDetail(root, slug);
  return renderList(root);
}

function renderList(root) {
  const params = new URLSearchParams(location.search);
  let page = 0, loadId = 0, timer;
  root.innerHTML = `<section class="catalog-page npc-page">
    <header class="ym-page-head"><div><h1>NPC 정보</h1><p>마을 사람들이 어느 맵에 서 있는지, 어떤 퀘스트를 주는지 찾아보세요.</p></div></header>
    <div class="catalog-tools npc-tools"><label class="field catalog-search"><span>NPC 검색</span><input data-npc-search type="search" placeholder="NPC·맵·지역 이름 (예: 헬레나, 헤네시스)" value="${escapeHtml(params.get("q") ?? "")}" autocomplete="off" /></label></div>
    <p class="hint" data-npc-count aria-live="polite"></p>
    <div class="npc-grid" data-npc-list></div>
    <nav class="catalog-pager" aria-label="NPC 페이지"><button type="button" data-prev>이전</button><span data-page></span><button type="button" data-next>다음</button></nav>
  </section>`;
  const search = root.querySelector("[data-npc-search]");
  function syncAddress() {
    const next = new URLSearchParams(location.search);
    const q = search.value.trim();
    if (q) next.set("q", q); else next.delete("q");
    const query = next.toString();
    history.replaceState(history.state, "", location.pathname + (query ? `?${query}` : ""));
  }
  async function load() {
    const request = ++loadId;
    const list = root.querySelector("[data-npc-list]");
    list.innerHTML = `<p class="empty">NPC를 찾는 중입니다.</p>`;
    root.querySelectorAll(".catalog-pager button").forEach(b => b.disabled = true);
    const result = await catalogRpc("catalog_search_npcs", { p_query: search.value.trim(), p_page: page });
    if (!root.isConnected || request !== loadId) return;
    if (result.error) { list.innerHTML = `<p class="empty">${escapeHtml(catalogError(result.error))}</p>`; return; }
    const rows = result.data?.rows ?? [], total = result.data?.total ?? 0;
    root.querySelector("[data-npc-count]").textContent = `${formatCount(total)}명 중 ${rows.length}명`;
    root.querySelector("[data-page]").textContent = `${page + 1} / ${Math.max(1, Math.ceil(total / PAGE))}`;
    root.querySelector("[data-prev]").disabled = page === 0;
    root.querySelector("[data-next]").disabled = (page + 1) * PAGE >= total;
    list.innerHTML = rows.length ? rows.map((n, i) => {
      const place = n.first_map ? `<span class="npc-card-place">${mapRegionIcon(n.first_map.street_name, n.first_map.source_id)}${escapeHtml(n.first_map.name)}${n.map_count > 1 ? ` <em>외 ${escapeHtml(formatCount(n.map_count - 1))}곳</em>` : ""}</span>` : `<span class="npc-card-place is-none">맵 위치 미확인</span>`;
      return `<a class="npc-card ym-glass" href="${npcHref(n)}" style="--i:${Math.min(i, 16)}"><span class="npc-face">${npcImage(n, "npc-face-image", 56) || initial(n.name)}</span><span class="npc-card-copy"><b title="${escapeHtml(n.name)}">${escapeHtml(n.name)}</b>${place}${n.quest_count ? `<span class="ym-badge is-gold npc-quest-badge">퀘스트 ${escapeHtml(formatCount(n.quest_count))}</span>` : ""}</span></a>`;
    }).join("") : `<p class="empty">검색 결과가 없습니다.</p>`;
  }
  search.addEventListener("input", () => { clearTimeout(timer); ++loadId; page = 0; timer = setTimeout(() => { if (root.isConnected) { syncAddress(); void load(); } }, 300); });
  root.addEventListener("click", event => {
    if (event.target.closest("[data-prev]")) page = Math.max(0, page - 1);
    else if (event.target.closest("[data-next]")) page++;
    else return;
    sfx("tick"); clearTimeout(timer); void load();
    root.querySelector(".npc-tools")?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  });
  void load();
}

async function renderDetail(root, slug) {
  root.innerHTML = `<section class="catalog-page npc-detail-page"><div class="catalog-detail-actions"><a class="catalog-back-link" href="/npcs/">← NPC 목록</a><span class="catalog-detail-actions-gap"></span><button type="button" class="catalog-pill-button" data-npc-refresh>새로 확인</button></div><div data-npc-detail><p class="empty">NPC 정보를 불러오는 중입니다.</p></div></section>`;
  root.querySelector("[data-npc-refresh]").addEventListener("click", () => { clearCatalogCache(); void renderDetail(root, slug); });
  const result = await catalogRpc("catalog_npc_detail", { p_source_id: Number(slug) });
  if (!root.isConnected) return;
  const slot = root.querySelector("[data-npc-detail]");
  if (result.error) { slot.innerHTML = `<p class="empty">${escapeHtml(catalogError(result.error))}</p>`; return; }
  if (!result.data?.npc) { slot.innerHTML = `<p class="empty">NPC 번호 ${escapeHtml(slug)}을(를) 찾을 수 없습니다. <a href="/npcs/">목록에서 다시 찾아 주세요.</a></p>`; return; }
  const { npc, maps = [], start_quests: starts = [], end_quests: ends = [] } = result.data;
  const title = `메랜 ${npc.name} NPC — 위치·퀘스트 | Your Maple`;
  root.dataset.docTitle = title;
  document.title = title;
  const canonical = document.querySelector('link[rel="canonical"]');
  if (canonical) canonical.href = `https://yourmaple.kr${npcHref(npc)}`;
  const streets = [...new Set(maps.map(m => m.street_name).filter(Boolean))];
  slot.innerHTML = `<header class="npc-hero ym-glass">
      <div class="npc-hero-stage"><span class="npc-hero-glow" aria-hidden="true"></span>${npcImage(npc, "npc-hero-image", 160, true) || initial(npc.name)}</div>
      <div class="npc-hero-copy">
        ${streets.length ? `<span class="map-card-street">${mapRegionIcon(streets[0])}${escapeHtml(streets.slice(0, 3).join(" · "))}</span>` : ""}
        <h1>${escapeHtml(npc.name)}${npc.name_source === "operator" ? ` <span class="ym-badge map-name-badge" title="관리자가 고친 이름">고친 이름</span>` : ""}</h1>
        <div class="map-hero-stats npc-hero-stats"><div><span>NPC 번호</span><strong>${escapeHtml(String(npc.source_id))}</strong></div><div><span>서 있는 맵</span><strong>${formatCount(maps.length)}곳</strong></div><div><span>시작 퀘스트</span><strong>${formatCount(starts.length)}개</strong></div><div><span>완료 퀘스트</span><strong>${formatCount(ends.length)}개</strong></div></div>
      </div>
    </header>
    <section class="catalog-detail-panel ym-glass npc-places"><h2>만날 수 있는 곳</h2>${maps.length ? `<div class="npc-place-grid">${maps.map((m, i) => placeCard(m, npc, i)).join("")}</div>` : `<p class="hint">맵 위 위치가 확인되지 않은 NPC예요. 퀘스트 정보의 시작 맵을 참고해 주세요.</p>`}</section>
    ${questPanel("이 NPC가 주는 퀘스트", starts, "시작")}
    ${questPanel("이 NPC에게 완료하는 퀘스트", ends, "완료")}
    <p class="hint">NPC·위치는 공개 게임 데이터 기준이에요. 메이플랜드와 다를 수 있어요.</p>`;
}

// 맵 카드: 미니맵 위에 NPC 자리를 금빛 점으로. 미니맵 좌표가 없으면 그림만.
function placeCard(m, npc, i) {
  const mm = m.minimap;
  const pos = mm?.w > 0 && mm?.h > 0 ? mapPoint({ x: -mm.cx, y: -mm.cy, w: mm.w, h: mm.h }, Number(m.x), Number(m.y)) : null;
  return `<a class="npc-place" href="${mapHref(m, npc.source_id)}" style="--i:${Math.min(i, 16)}">
    <span class="npc-place-art">${minimapImage(m.source_id, m.image_v)}${pos ? `<i class="npc-place-dot" style="left:${pos.left}%;top:${pos.top}%" aria-hidden="true"></i>` : ""}</span>
    <span class="npc-place-copy"><span class="map-card-street">${mapRegionIcon(m.street_name, m.source_id)}${escapeHtml(m.street_name ?? "지역 미제공")}</span><b>${escapeHtml(m.name)}</b><small>맵에서 보기 →</small></span>
  </a>`;
}

function questPanel(title, quests, role) {
  if (!quests.length) return "";
  return `<section class="catalog-detail-panel ym-glass npc-quests"><h2>${escapeHtml(title)} <small>${formatCount(quests.length)}개</small></h2><ul class="npc-quest-list">${quests.map((q, i) => `<li style="--i:${Math.min(i, 20)}"><a href="/quests/${encodeURIComponent(String(q.source_id))}/"><span class="npc-quest-lv">${q.min_level == null ? "Lv -" : `Lv.${escapeHtml(formatCount(q.min_level))}`}</span><b>${escapeHtml(q.name)}</b>${q.region ? `<small>${escapeHtml(q.region)}</small>` : ""}<span class="npc-quest-role is-${role === "시작" ? "start" : "end"}">${role}</span></a></li>`).join("")}</ul></section>`;
}
