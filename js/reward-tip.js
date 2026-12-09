// 퀘스트 보상 아이템에 마우스를 올리면(또는 키보드로 고르면) 작은 정보 창을 띄운다(2026-12-09 사용자 요청).
// 그림·이름·개수는 바로, 종류·레벨·효과·옵션·설명은 공용 도감에서 불러와 채운다(한 번 불러온 것은 기억).
// 터치로는 띄우지 않는다(누르면 원래 동작: 목록은 퀘스트 상세, 상세는 아이템 도감으로 이동).
import { catalogRpc } from "./catalog-api.js";
import { catalogImage } from "./catalog-image.js";
import { equipmentTypeName, isEquipment } from "./catalog-equipment.js";
import { escapeHtml, formatCount } from "./format.js";
import { itemOptionFields, sortByOption } from "./item-options.js";
import { displayItemText } from "./item-text.js";

const labels = { ...Object.fromEntries(itemOptionFields.map(f => [f.key, f.label])), hp_percent: "HP 증가율", mp_percent: "MP 증가율", defense: "물리 방어력", magic_defense: "마법 방어력", accuracy: "명중률", avoidability: "회피율" };
const KIND = { 소비: "소비", Use: "소비", 설치: "설치", Setup: "설치", 기타: "기타", Etc: "기타", 캐시: "캐시", Cash: "캐시" };
const cache = new Map(); // 아이템 번호(또는 uuid) → Promise<detail|null>
let tip = null, current = null, showTimer = 0, loadId = 0;

function loadDetail(sid, uuid) {
  const key = uuid || sid;
  if (!cache.has(key)) {
    cache.set(key, (async () => {
      let id = uuid;
      if (!id) {
        const found = await catalogRpc("catalog_search_items", { p_query: String(sid), p_page: 0 });
        id = (found.data?.rows ?? []).find(row => String(row.source_id) === String(sid))?.id;
      }
      if (!id) return null;
      const out = await catalogRpc("catalog_item_detail", { p_id: id });
      return out.error ? null : out.data ?? null;
    })().catch(() => null));
  }
  return cache.get(key);
}

const signed = v => (Number(v) > 0 ? `+${formatCount(v)}` : formatCount(v));

function detailHtml(data) {
  if (!data?.item) return `<p class="rt-note">도감에 자세한 정보가 없어요.</p>`;
  const { item, stats = [], jobs = [] } = data;
  const shown = displayItemText(item);
  const equip = isEquipment(item);
  const kind = equip ? equipmentTypeName(item.subcategory) || "장비" : KIND[item.category] ?? item.category ?? "";
  const level = Number(item.required_level) > 0 ? `Lv.${formatCount(item.required_level)}` : "";
  const head = [kind, level, equip && jobs.length ? jobs.join("·") : ""].filter(Boolean).map(t => `<span>${escapeHtml(t)}</span>`).join("");
  const list = sortByOption(stats.length ? stats : Object.entries(shown.options).map(([stat_key, base_value]) => ({ stat_key, base_value })))
    .filter(s => s.stat_key !== "remaining_upgrades" && s.base_value != null && Number(s.base_value) !== 0 && labels[s.stat_key]);
  const upgrades = stats.find(s => s.stat_key === "remaining_upgrades")?.base_value;
  const opts = list.slice(0, 8).map(s => `<li><span>${escapeHtml(labels[s.stat_key])}</span><b>${escapeHtml(signed(s.base_value))}</b></li>`).join("");
  // 장비는 효과 글이 옵션과 같은 내용이라(공격력·업그레이드 횟수 등) 옵션만 보인다.
  const effects = (equip && list.length ? [] : shown.effects).slice(0, 4).map(line => `<li>${escapeHtml(line)}</li>`).join("");
  const desc = (shown.description || "").trim();
  return (head ? `<p class="rt-meta">${head}</p>` : "")
    + (effects ? `<ul class="rt-effects">${effects}</ul>` : "")
    + (opts ? `<ul class="rt-opts">${opts}</ul>` : "")
    + (upgrades ? `<p class="rt-up">업그레이드 가능 ${escapeHtml(formatCount(upgrades))}회</p>` : "")
    + (desc ? `<p class="rt-desc">${escapeHtml(desc.length > 110 ? `${desc.slice(0, 110)}…` : desc)}</p>` : "")
    || `<p class="rt-note">설명이 없는 아이템이에요.</p>`;
}

function place(anchor) {
  const a = anchor.getBoundingClientRect(), t = tip.getBoundingClientRect();
  let left = a.left + a.width / 2 - t.width / 2;
  left = Math.max(8, Math.min(left, innerWidth - t.width - 8));
  let top = a.top - t.height - 10;
  const below = top < 8;
  if (below) top = a.bottom + 10;
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(Math.max(8, Math.min(top, innerHeight - t.height - 8)))}px`;
  tip.classList.toggle("is-below", below);
}

let conditionsOf = null; // 퀘스트 번호 → Promise<html> (화면이 넘겨준다)

function showConditions(anchor) {
  const sid = anchor.dataset.condTip;
  tip.innerHTML = `<div class="rt-head is-cond"><span class="rt-title"><b>완료 조건</b><small>${escapeHtml(anchor.dataset.condName || "")}</small></span></div><div class="rt-body" data-rt-body><p class="rt-note is-loading">조건을 불러오는 중…</p></div>`;
  const my = loadId;
  void Promise.resolve(conditionsOf?.(sid)).catch(() => null).then(html => {
    if (my !== loadId || current !== anchor || !tip) return;
    tip.querySelector("[data-rt-body]").innerHTML = html || `<p class="rt-note">조건 정보를 불러오지 못했어요.</p>`;
    place(anchor);
  });
}

function show(anchor) {
  if (!tip) {
    tip = document.createElement("div");
    tip.className = "rt-tip";
    tip.setAttribute("role", "tooltip");
    tip.id = "reward-tip";
    document.body.append(tip);
  }
  current = anchor;
  if (anchor.dataset.condTip) {
    loadId += 1;
    showConditions(anchor);
    anchor.setAttribute("aria-describedby", "reward-tip");
    tip.classList.add("is-on");
    place(anchor);
    return;
  }
  const { rewardTip: sid, rewardUuid: uuid, rewardName: name = "", rewardCount: count = "1", rewardImage: image = "", rewardNote: note = "" } = anchor.dataset;
  const art = anchor.querySelector("img")?.getAttribute("src") || image;
  tip.innerHTML = `<div class="rt-head"><span class="rt-art">${art ? catalogImage(art, "", 40) : ""}</span><span class="rt-title"><b>${escapeHtml(name || `아이템 ${sid}`)}</b>${Number(count) > 1 ? `<em>×${escapeHtml(formatCount(count))}</em>` : ""}${note ? `<small>${escapeHtml(note)}</small>` : ""}</span></div><div class="rt-body" data-rt-body><p class="rt-note is-loading">정보를 불러오는 중…</p></div>`;
  anchor.setAttribute("aria-describedby", "reward-tip");
  tip.classList.add("is-on");
  place(anchor);
  const my = ++loadId;
  void loadDetail(sid, uuid).then(data => {
    if (my !== loadId || current !== anchor || !tip) return;
    tip.querySelector("[data-rt-body]").innerHTML = detailHtml(data);
    place(anchor);
  });
}

function hide() {
  clearTimeout(showTimer);
  loadId += 1;
  current?.removeAttribute("aria-describedby");
  current = null;
  tip?.classList.remove("is-on");
}

/** root 안의 [data-reward-tip](보상 아이템)·[data-cond-tip](완료 조건) 요소에 정보 창을 단다(화면마다 한 번).
 *  conditions: 퀘스트 번호를 받아 조건 목록 HTML 을 돌려주는 함수(2026-12-09 사용자 요청: 단단한 뿔 100개처럼 그림과 함께). */
export function mountRewardTips(root, { conditions = null } = {}) {
  if (conditions) conditionsOf = conditions;
  root.addEventListener("pointerover", event => {
    if (event.pointerType !== "mouse") return;
    const anchor = event.target.closest?.("[data-reward-tip], [data-cond-tip]");
    if (!anchor || anchor === current) return;
    clearTimeout(showTimer);
    showTimer = setTimeout(() => { if (anchor.isConnected && anchor.matches(":hover")) show(anchor); }, 120);
  });
  root.addEventListener("pointerout", event => {
    const anchor = event.target.closest?.("[data-reward-tip], [data-cond-tip]");
    if (!anchor || anchor.contains(event.relatedTarget)) return;
    clearTimeout(showTimer);
    if (anchor === current) hide();
  });
  root.addEventListener("focusin", event => { const anchor = event.target.closest?.("[data-reward-tip], [data-cond-tip]"); if (anchor && anchor.matches(":focus-visible")) show(anchor); });
  root.addEventListener("focusout", event => { if (event.target.closest?.("[data-reward-tip], [data-cond-tip]") === current) hide(); });
  root.addEventListener("pointerdown", hide);
}
// 스크롤·화면 이동·Esc 때는 닫는다(창은 body 에 하나뿐이라 한 번만 단다).
addEventListener("scroll", () => current && hide(), true);
addEventListener("popstate", hide);
addEventListener("keydown", event => { if (event.key === "Escape" && current) hide(); });
