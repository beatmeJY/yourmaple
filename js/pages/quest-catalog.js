// 퀘스트 정보(2026-11-23 사용자 요청, sql/077): 수집한 퀘스트 목록·상세. 완료 조건·보상의 아이템·몬스터는 우리 도감과,
// 시작·완료 맵은 맵 정보와, 선행·다음 퀘스트는 서로 잇는다. 이름·레벨·보상 수치가 틀리면 관리자가 "퀘스트 수정"으로 고친다.
// 예전 개인 퀘스트 기록 화면(js/pages/quests.js)은 "my-quests"(숨김)로 남겨 두었다.
import { openLevelEditor, openQuickStart } from "../quick-start.js";
import { canReviewCatalog } from "../catalog-review.js";
import { catalogError } from "../catalog.js";
import { catalogRpc, clearCatalogCache } from "../catalog-api.js";
import { catalogImage, catalogMonsterImage, mountCatalogImageFallback } from "../catalog-image.js";
import { escapeHtml, formatCount } from "../format.js";
import { mountHistoryDialog } from "../catalog-history.js";
import { questSlugFromPath } from "../route-url.js";
import { questJobGroups, questJobText } from "../quest-jobs.js";
import { getSupabase } from "../supabase-client.js";
import { eligible, loadCharacters } from "../quest-characters.js";
import { notify } from "../toast.js";
import { burstAt, sfx } from "../effects.js";
import { isLoggedIn, requireLogin } from "../session.js";
import { jobDisplayName, jobRecord, jobStyle } from "../job-label.js";
import { translateDbError } from "../db-error.js";
import { OTHER_AREA, QUEST_AREAS, questAreaOf, questAreas, questRegionFilter } from "../quest-regions.js";
import { openQuestItemsEditor } from "../quest-items-editor.js";
import { openQuestDelete } from "../quest-delete.js";
import { mountRewardTips } from "../reward-tip.js";
import { addMoneyQuest, isMoneyQuest, loadMoneyQuests, moneyQuestHasValues, removeMoneyQuest } from "../money-quests-store.js";

const API = "https://maplestory.io/api";
const safeVersion = v => /^[a-z]{3}\/\d{1,4}$/.test(String(v ?? "").toLowerCase()) ? String(v).toLowerCase() : "";
const questHref = q => `/quests/${encodeURIComponent(String(q.source_id))}/`;
const levelText = q => q.min_level == null && q.max_level == null ? "레벨 제한 없음"
  : q.max_level == null ? `Lv.${formatCount(q.min_level)}~` : q.min_level == null ? `~Lv.${formatCount(q.max_level)}`
  : q.min_level === q.max_level ? `Lv.${formatCount(q.min_level)}` : `Lv.${formatCount(q.min_level)}~${formatCount(q.max_level)}`;
const METHOD = { fixed: ["모두 받아요", "보상 아이템을 모두 받아요."], random: ["하나를 무작위로", "아래 중 하나를 무작위로 받아요."], select: ["하나를 골라요", "아래 중 하나를 골라서 받아요."], always: ["늘 받아요", "아래 보상은 늘 받아요."] };

// 그림: 정해진 버전 → 옛 버전(gms/83) → 최신 한국판(kms/284) 순서로 시도한다(맵 정보와 같은 방식).
function apiImage(kind, id, version, className, size) {
  const sid = encodeURIComponent(String(id));
  const urls = [...new Set([safeVersion(version), "gms/83", "kms/284"].filter(Boolean))].map(v => `${API}/${v}/${kind}/${sid}/icon`);
  return catalogImage(urls[0], className, size).replace("<img data-catalog-image", `<img data-catalog-image data-alts="${urls.slice(1).join(" ")}"`);
}
const npcImage = (npc, size = 56) => npc?.id ? apiImage("npc", npc.id, npc.v, "qc-npc-image", size) : "";
const initial = name => `<b class="qc-initial">${escapeHtml([...(name ?? "?")][0] ?? "?")}</b>`;

// 조건·보상 한 줄: 우리 도감에 있으면 도감 이름·그림·링크, 없으면 수집 이름과 공개 그림.
function entryParts(x, size) {
  if (x.item) return { name: x.item.name, href: x.item.source_id ? `/items/${encodeURIComponent(x.item.source_id)}/` : "", art: catalogImage(x.item.image_url, "qc-entry-image", size) || apiImage("item", x.i, x.v, "qc-entry-image", size), kind: "item" };
  if (x.monster) return { name: x.monster.name, href: x.monster.source_id ? `/monsters/${encodeURIComponent(x.monster.source_id)}/` : "", art: catalogMonsterImage(x.monster, size), kind: "monster", level: x.monster.level };
  if (x.m) return { name: x.n ?? `몬스터 ${x.m}`, href: "", art: catalogMonsterImage({ source_id: x.m, name: x.n ?? "", image_url: `${API}/${safeVersion(x.v) || "gms/83"}/mob/${encodeURIComponent(x.m)}/render/stand` }, size), kind: "monster" };
  return { name: x.n ?? `아이템 ${x.i}`, href: "", art: apiImage("item", x.i, x.v, "qc-entry-image", size), kind: "item" };
}

// 시작 맵 아이콘(2026-12-09 사용자 요청): 목록 자료엔 맵 번호가 없어 공개 퀘스트 표에서 한 번에 받아 기억한다.
const startMaps = new Map(); // 퀘스트 번호 → 시작 맵 번호(없으면 null)
const mapIcon = id => id ? apiImage("map", id, "gms/92", "qc-map-icon", 18).replace("<img ", `<img aria-hidden="true" `) : "";
const regionHtml = q => `<span class="qc-region" data-region-sid="${escapeHtml(String(q.source_id))}">${mapIcon(startMaps.get(String(q.source_id)))}<span>${escapeHtml(q.region ?? "지역 없음")}</span></span>`;
// 줄 앞머리: 레벨 → 시작 NPC(얼굴+이름) → 지도 아이콘+지역. 2026-12-09 사용자 결정.
const npcTag = npc => `<span class="qc-card-npc"${npc?.n ? ` title="시작 NPC ${escapeHtml(npc.n)}"` : ""}><span class="qc-npc-face">${npc ? npcImage(npc, 32) || initial(npc.n) : initial("?")}</span><span class="qc-npc-name">${escapeHtml(npc?.n ?? "NPC 미제공")}</span></span>`;
async function fillStartMaps(root, rows) {
  const want = [...new Set(rows.map(r => String(r.source_id)))].filter(id => !startMaps.has(id));
  if (want.length) {
    const supabase = await getSupabase();
    const out = await supabase.from("catalog_quests").select("source_id, start_map").in("source_id", want.map(Number));
    if (out.error) return;
    for (const id of want) startMaps.set(id, null);
    for (const r of out.data ?? []) startMaps.set(String(r.source_id), r.start_map ?? null);
  }
  if (!root.isConnected) return;
  root.querySelectorAll("[data-region-sid]").forEach(el => {
    if (el.querySelector(".qc-map-icon")) return;
    const icon = mapIcon(startMaps.get(el.dataset.regionSid));
    if (icon) el.insertAdjacentHTML("afterbegin", icon);
  });
}

// 보상 아이템 정보 창(js/reward-tip.js)에 넘길 값. 2026-12-09 사용자 요청.
function rewardTipAttrs(x) {
  const sid = x.item?.source_id ?? x.i;
  if (sid == null) return "";
  const note = [x.r ? "그중 하나" : "", x.j ? "맞는 직업만" : ""].filter(Boolean).join(" · ");
  return ` data-reward-tip="${escapeHtml(String(sid))}"${x.item?.id ? ` data-reward-uuid="${escapeHtml(x.item.id)}"` : ""} data-reward-name="${escapeHtml(x.item?.name ?? x.n ?? "")}" data-reward-count="${escapeHtml(String(x.c ?? 1))}"${note ? ` data-reward-note="${escapeHtml(note)}"` : ""}`;
}

// 완료 조건 정보 창: 퀘스트 상세(캐시됨)에서 조건을 읽어 "단단한 뿔 100개"처럼 그림과 함께. 2026-12-09 사용자 요청.
async function conditionTipHtml(sid, kind = "conditions") {
  const out = await catalogRpc("catalog_quest_detail", { p_source_id: Number(sid) });
  if (out.error) return "";
  if (kind === "rewards") return rewardTipHtml(out.data ?? {});
  const list = out.data?.conditions ?? [];
  if (!list.length) return `<p class="rt-note">모을 것·잡을 것이 없어요.</p>`;
  return `<ul class="rt-conds">${list.map(x => {
    const part = entryParts(x, 32);
    const n = Number(x.c ?? 1);
    const count = part.kind === "monster" ? `${formatCount(n)}마리` : `${formatCount(n)}개`;
    return `<li><span class="rt-cond-art">${part.art || initial(part.name)}</span><span class="rt-cond-name">${escapeHtml(part.name)}${part.kind === "monster" ? `<small>${part.level != null ? `Lv.${escapeHtml(formatCount(part.level))} ` : ""}몬스터</small>` : ""}</span><b>${escapeHtml(count)}</b></li>`;
  }).join("")}</ul>`;
}

// 보상 "…"에 마우스를 올리면 뜨는 보상 전체: EXP·메소와 아이템을 받는 방식(모두·무작위 하나·골라서 하나)별로 묶는다.
// 상세 화면 rewardList 와 같은 규칙(항목의 r=그중 하나, j=맞는 직업만). 2026-12-10 사용자 요청.
function rewardTipHtml(data) {
  const q = data.quest ?? {}, items = data.rewards ?? [];
  const nums = [q.reward_exp ? `<span class="rt-rw-pill is-exp">EXP ${escapeHtml(formatCount(q.reward_exp))}</span>` : "", q.reward_meso ? `<span class="rt-rw-pill is-meso">${escapeHtml(formatCount(q.reward_meso))} 메소</span>` : ""].join("");
  const row = x => { const part = entryParts(x, 32); const tags = [x.j ? "맞는 직업만" : ""].filter(Boolean);
    return `<li><span class="rt-cond-art">${part.art || initial(part.name)}</span><span class="rt-cond-name">${escapeHtml(part.name)}${tags.length ? `<small>${escapeHtml(tags.join(" · "))}</small>` : ""}</span>${Number(x.c ?? 1) > 1 ? `<b>×${escapeHtml(formatCount(Number(x.c)))}</b>` : ""}</li>`; };
  // 7개 이상이면 두 줄 칸으로 촘촘하게(창이 화면 밖으로 길어지지 않게).
  const group = (m, list) => `<p class="rt-rw-method"><span>${escapeHtml(METHOD[m]?.[0] ?? "보상 아이템")}</span>${escapeHtml(METHOD[m]?.[1] ?? "")}</p><ul class="rt-conds${list.length > 6 ? " is-dense" : ""}">${list.map(row).join("")}</ul>`;
  const body = items.length ? rewardList(q.reward_method, items, group) : `<p class="rt-note">보상 아이템은 없어요.</p>`;
  return `${nums ? `<div class="rt-rw-nums">${nums}</div>` : ""}${body}`;
}

// 목록 줄의 완료 조건(2026-12-09 사용자 요청, sql/103): 모을 아이템·잡을 몬스터 그림 + 개수 배지.
// 그림에 마우스를 올리면 그 아이템(도감 정보)·몬스터(레벨·HP·EXP)와 필요한 개수가 뜬다. 넘치면 "+n"(전체 조건 창).
// 103 실행 전(조건 목록 없음)에는 예전처럼 "조건 n" 글자만.
function conditionFaces(q, max = 3) {
  const total = Number(q.condition_count ?? 0);
  if (!total) return "";
  const list = Array.isArray(q.conditions) ? q.conditions : null;
  const condTip = ` data-cond-tip="${escapeHtml(String(q.source_id))}" data-cond-name="${escapeHtml(q.name)}"`;
  if (!list?.length) return `<span class="qc-card-goal"${condTip} aria-label="완료 조건 ${formatCount(total)}가지">조건 ${formatCount(total)}</span>`;
  const shown = list.slice(0, max), rest = total - shown.length;
  const faces = shown.map(x => {
    const part = entryParts(x, 22), n = Number(x.c ?? 1), mob = part.kind === "monster";
    const label = `${part.name} ${formatCount(n)}${mob ? "마리 잡기" : "개 모으기"}`;
    const tip = mob
      ? ` data-mon-tip="${escapeHtml(String(x.m))}" data-mon-name="${escapeHtml(part.name)}" data-mon-count="${escapeHtml(String(n))}"`
      : ` data-reward-tip="${escapeHtml(String(x.i))}" data-reward-name="${escapeHtml(part.name)}" data-reward-count="${escapeHtml(String(n))}" data-reward-note="${escapeHtml(`${formatCount(n)}개 모으기`)}"`;
    return `<span class="qc-gface${mob ? " is-mob" : ""}"${tip} aria-label="${escapeHtml(label)}">${part.art || initial(part.name)}<b>${mob ? "×" : ""}${escapeHtml(formatCount(n))}</b></span>`;
  }).join("");
  return `<span class="qc-card-goal is-faces"><span class="qc-goal-tag" aria-hidden="true">조건</span>${faces}${rest > 0 ? `<span class="qc-gface is-more"${condTip} aria-label="조건 ${formatCount(rest)}개 더">+${formatCount(rest)}</span>` : ""}</span>`;
}

// 캐릭터별 완료 체크(2026-12-07 사용자 요청, sql/090): 화면을 열면 먼저 어떤 캐릭터로 볼지 고른다(이 탭에서 한 번, 다음엔 마지막 캐릭터가 골라져 있음).
const PICK_KEY = "ym-quest-character";          // localStorage: 마지막으로 고른 캐릭터 id("" = 캐릭터 없이)
const STATUS = [["all", "전체"], ["todo", "안 깬 퀘스트"], ["done", "깬 퀘스트"]];
const ML_KEY = "ym-quest-mapleland";            // localStorage: "메랜 퀘스트만" 끔이면 "0"(2026-12-10, 기본 켬, sql/114)
const MINE_KEY = "ym-quest-mine";               // localStorage: "내 직업만" 끔이면 "0"(2026-12-07, 기본 켬)
const CHECK_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const readStore = (store, key) => { try { return store.getItem(key); } catch { return null; } };
const writeStore = (store, key, value) => { try { store.setItem(key, value); } catch { /* 저장소를 못 쓰면 이번 화면에서만 기억 */ } };
const missingFunction = error => error?.code === "PGRST202" || /Could not find the function|schema cache|does not exist/i.test(error?.message || "");

const charFace = (c, size = "") => c?.face_url ? `<img class="qc-who-img${size}" src="${escapeHtml(c.face_url)}" alt="" />` : `<b class="qc-who-initial">${escapeHtml([...(c?.name ?? "?")][0] ?? "?")}</b>`;
// 저장 중인 체크(busy 의 "캐릭터id:퀘스트번호")가 있는지.
const busyQuest = (busy, sid) => [...busy].some(k => k.endsWith(`:${sid}`));
// 줄 오른쪽 캐릭터 칩: 누르면 그 캐릭터의 깬 체크를 켜고 끈다(2026-12-07 사용자 요청).
// 2026-12-09 사용자 결정: 레벨 높은 순, 깬 캐릭터는 숨김, 5명까지 보이고 넘으면 5명 + 더보기(펼치면 나머지·깬 캐릭터도 보여 취소 가능).
const CHIP_SHOW = 5;
const openChips = new Set();   // 더보기로 펼친 퀘스트 번호
const recentDone = new Set();  // 이 화면에서 방금 체크한 "캐릭터id:퀘스트번호"(다시 그려도 그 자리에 남겨 바로 취소할 수 있게)
function charChips(q, ctx) {
  if (ctx.empty) return `<div class="qc-cchips"><button type="button" class="qc-add-char" data-quest-quickstart aria-label="캐릭터 만들기" title="캐릭터 만들기"><i aria-hidden="true"></i></button></div>`;
  const sid = String(q.source_id), num = Number(q.source_id);
  const list = eligible(q, ctx.characters).sort((a, b) => (b.level ?? 0) - (a.level ?? 0) || String(a.name).localeCompare(String(b.name), "ko"));
  // 받을 수 있는 캐릭터가 없으면 레벨 조정 + 캐릭터 더 등록 버튼(2026-12-09 사용자 요청).
  if (!list.length) return `<div class="qc-cchips"><button type="button" class="qc-level-fix" data-quest-levels data-min="${q.min_level ?? ""}" data-max="${q.max_level ?? ""}" data-name="${escapeHtml(q.name)}" title="내 캐릭터 레벨 고치기">Lv 조정</button><button type="button" class="qc-add-char" data-quest-quickstart aria-label="캐릭터 더 등록" title="캐릭터 더 등록"><i aria-hidden="true"></i></button></div>`;
  const isDone = c => ctx.sets.get(c.id)?.has(num) ?? false;
  const shownList = list.filter(c => !isDone(c) || recentDone.has(`${c.id}:${sid}`));
  const past = list.filter(c => isDone(c) && !recentDone.has(`${c.id}:${sid}`));
  const cut = Math.min(shownList.length, CHIP_SHOW);
  const chip = (c, extra) => {
    const done = isDone(c);
    return `<button type="button" class="qc-cchip${done ? " is-done" : ""}${extra ? " is-extra" : ""}" data-quest-check="${escapeHtml(sid)}" data-char="${escapeHtml(c.id)}" aria-pressed="${done}" aria-label="${escapeHtml(c.name)} ${escapeHtml(q.name)} ${done ? "깬 것 취소" : "깼어요"}" title="${escapeHtml(c.name)}${c.level != null ? ` · Lv.${escapeHtml(formatCount(c.level))}` : ""}" style="${jobStyle(jobRecord(c))}"${ctx.busy.has(`${c.id}:${sid}`) ? ` aria-busy="true"` : ""}><span class="qc-cchip-face">${charFace(c)}</span><span class="qc-cchip-name">${escapeHtml(c.name)}</span><span class="qc-cchip-box" aria-hidden="true">${CHECK_SVG}</span></button>`;
  };
  const hidden = shownList.length - cut;
  const open = openChips.has(sid);
  const more = hidden || past.length
    ? `<button type="button" class="qc-cchip-more" data-chip-more="${escapeHtml(sid)}" aria-expanded="${open}" title="${open ? "접기" : `${hidden ? `캐릭터 ${hidden}명 더` : ""}${hidden && past.length ? " · " : ""}${past.length ? `깬 캐릭터 ${past.length}명` : ""}`}">${open ? "접기" : hidden ? `+${formatCount(hidden)}` : `깬 ${formatCount(past.length)}`}</button>`
    : "";
  const none = !shownList.length ? `<span class="qc-cchips-none">모두 깼어요</span>` : "";
  return `<div class="qc-cchips${open ? " is-open" : ""}" data-chips="${escapeHtml(sid)}">${none}${shownList.map((c, i) => chip(c, i >= cut)).join("")}${past.map(c => chip(c, true)).join("")}${more}</div>`;
}
// 돈 되는 퀘스트 ☆ 버튼(2026-12-12 사용자 요청, sql/116): 목록 줄 왼쪽·상세 머리에. 로그인했고 116 표가 있을 때만 보인다.
let moneyReady = false;
const starButton = (sid, big = false) => {
  const on = isMoneyQuest(sid);
  return `<button type="button" class="qc-star${big ? " is-big" : ""}${on ? " is-on" : ""}" data-money-star="${escapeHtml(String(sid))}" aria-pressed="${on}" aria-label="${on ? "돈 되는 퀘스트에서 빼기" : "돈 되는 퀘스트에 넣기"}" title="${on ? "돈 되는 퀘스트에서 빼기" : "돈 되는 퀘스트에 넣기"}"><span aria-hidden="true">${on ? "★" : "☆"}</span>${big ? `<b>${on ? "돈 되는 퀘스트에 넣었어요" : "돈 되는 퀘스트에 넣기"}</b>` : ""}</button>`;
};
function decorateStars(box) {
  if (!moneyReady || !box) return;
  for (const slot of box.querySelectorAll("[data-money-star-slot]")) slot.outerHTML = starButton(slot.dataset.moneyStarSlot, true);
  for (const cell of box.querySelectorAll(".qc-cell:not(.qc-chain-cell)")) {
    if (cell.querySelector(":scope > [data-money-star]")) continue;
    const sid = cell.querySelector(":scope > a.qc-card")?.getAttribute("href")?.match(/^\/quests\/(\d+)\/$/)?.[1];
    if (!sid) continue;
    cell.classList.add("has-star");
    cell.insertAdjacentHTML("afterbegin", starButton(sid));
  }
}
function mountMoneyStars(root) {
  if (!isLoggedIn()) return;
  void loadMoneyQuests({ fresh: true }).then(state => {
    moneyReady = state.ready === true && !state.error;
    if (root.isConnected) decorateStars(root);
  });
  root.addEventListener("click", async event => {
    const button = event.target.closest("[data-money-star]");
    if (!button || button.getAttribute("aria-busy") === "true") return;
    event.preventDefault();
    const sid = button.dataset.moneyStar, on = isMoneyQuest(sid), big = button.classList.contains("is-big");
    if (on && moneyQuestHasValues(sid) && !window.confirm("돈 되는 퀘스트에서 뺄까요? 적어 둔 1회 수익·걸리는 시간도 지워져요.")) return;
    button.setAttribute("aria-busy", "true");
    const result = on ? await removeMoneyQuest(sid) : await addMoneyQuest(sid);
    button.removeAttribute("aria-busy");
    if (result.error) { notify(`${on ? "빼지" : "넣지"} 못했어요. ${translateDbError(result.error)}`, "error"); return; }
    for (const el of root.querySelectorAll(`[data-money-star="${CSS.escape(sid)}"]`)) el.outerHTML = starButton(sid, el.classList.contains("is-big"));
    const fresh = root.querySelector(`[data-money-star="${CSS.escape(sid)}"]${big ? ".is-big" : ":not(.is-big)"}`);
    fresh?.focus({ preventScroll: true });
    if (!on) { sfx("check"); if (fresh) burstAt(fresh, ["#ffd76a", "#ffb347", "#fff1b8"], 14, 0.7); notify("돈 되는 퀘스트에 넣었어요.", "success", { label: "목록 보기", onClick: () => { history.pushState(null, "", "/money-quests/"); window.dispatchEvent(new PopStateEvent("popstate")); } }); }
    else sfx("tick");
  });
}
const charJob = c => { const job = jobRecord(c); return `<span class="qc-who-job" style="${jobStyle(job)}">${escapeHtml(jobDisplayName(job) || c.job || "직업 미정")}</span>`; };

export async function render(root) {
  mountCatalogImageFallback(root);
  mountRewardTips(root, { conditions: conditionTipHtml });
  mountMoneyStars(root);
  const slug = questSlugFromPath(location.pathname);
  if (slug) return renderDetail(root, slug);
  const params = new URLSearchParams(location.search);
  // 예전 주소(?region=헤네시스)는 그 지역이 든 큰 지역으로 연다.
  let region = params.get("region") ?? "", area = params.get("area") ?? (region ? questAreaOf(region === "-" ? "" : region) : "");
  if (region === "-") region = "";
  else if (!region && area) region = "*";
  if (!params.has("region") && !area) region = "*";
  let status = STATUS.some(([key]) => key === params.get("done")) ? params.get("done") : "all";
  let page = 0, loadId = 0, timer, counts = null, doneCounts = {}, jobCounts = {}, jobDoneCounts = {}, areas = null, boardReady = null;
  // 직업 기준(sql/093): jobReady=false 면 093 실행 전, job 은 마지막 응답의 { known, total, done }.
  // 메랜 퀘스트만(sql/114): mlReady=false 면 114 실행 전이라 버튼을 숨긴다.
  let ml = readStore(localStorage, ML_KEY) !== "0", mlReady = null;
  let mine = readStore(localStorage, MINE_KEY) !== "0", jobReady = null, job = { known: false, total: null, done: null };
  let characters = [], doneByCharacter = null, doneSets = null, character = null, rows = [];
  // 연속 퀘스트 묶음(sql/091): 펼친 묶음 root, 펼친 묶음의 퀘스트 목록(root → 배열·null=불러오는 중·{error}), 저장 중인 체크.
  const chains = new Map(), openChains = new Set(), busy = new Set();
  root.innerHTML = `<section class="catalog-page qc-page"><header class="ym-page-head"><div><h1>퀘스트 정보</h1><p>지역별로 퀘스트를 찾고, 캐릭터마다 깬 퀘스트를 체크해 보세요.</p></div><div><a class="mo-ghost" href="/quest-review/" data-quest-review-link hidden>퀘스트 검토함</a><a class="mo-ghost" href="/quest-levels/" data-quest-review-link hidden>시작 레벨 확인</a></div></header>
    <div class="qc-who" data-quest-who></div>
    <div class="qc-main" data-quest-main>
    <div class="catalog-tools qc-tools"><label class="field catalog-search"><span>퀘스트 검색</span><input data-quest-search placeholder="퀘스트·NPC·아이템·몬스터 이름 (예: 달팽이, 헬레나)" maxlength="100" value="${escapeHtml(params.get("q") ?? "")}" /></label>
    <label class="field qc-level"><span>내 레벨</span><input data-quest-level type="number" inputmode="numeric" min="1" max="300" placeholder="모든 레벨" value="${escapeHtml(/^\d{1,3}$/.test(params.get("lv") ?? "") ? params.get("lv") : "")}" /></label>
    <button type="button" class="mo-ghost qc-mylevel" data-quest-mylevel hidden></button>
    <button type="button" class="qc-mine qc-ml${ml ? " is-on" : ""}" data-quest-ml aria-pressed="${ml}" title="아란·에반·듀얼블레이드처럼 메이플랜드에 아직 없는 직업의 퀘스트는 빼고 보기"><i aria-hidden="true"></i>메랜 퀘스트만</button>
    <button type="button" class="mo-ghost" data-quest-refresh>새로 확인</button></div>
    <div class="qc-status" data-quest-status role="group" aria-label="깬 퀘스트 보기" hidden></div>
    <div class="qc-areas" data-quest-areas role="group" aria-label="큰 지역"></div>
    <div class="catalog-filters" data-quest-regions></div><p class="hint" data-quest-count aria-live="polite"></p><p class="hint qc-board-note" data-quest-note hidden></p><div class="qc-grid" data-quest-list></div>
    <nav class="catalog-pager" aria-label="퀘스트 페이지"><button type="button" data-prev>이전</button><span data-page></span><button type="button" data-next>다음</button></nav></div></section>`;
  const search = root.querySelector("[data-quest-search]");
  void canReviewCatalog().then(allowed => { if (allowed) root.querySelectorAll("[data-quest-review-link]").forEach(link => { link.hidden = false; }); });
  const levelInput = root.querySelector("[data-quest-level]");
  const level = () => { const n = Number(levelInput.value); return Number.isInteger(n) && n >= 1 && n <= 300 ? n : null; };
  const checkable = () => !!character && boardReady === true;
  const byJob = () => checkable() && jobReady === true && job.known;
  // 캐릭터 칩에 넘기는 것(로그인·090 이후에만).
  // 캐릭터가 하나도 없으면 줄마다 점선 + 동그라미(누르면 계정·캐릭터 만들기, 2026-12-09 사용자 요청).
  const chipCtx = () => !isLoggedIn() || boardReady !== true ? null : !characters.length ? { characters, sets: new Map(), busy, empty: true } : doneSets ? { characters, sets: doneSets, busy } : null;
  function syncAddress() {
    const next = new URLSearchParams(location.search);
    const q = search.value.trim(), lv = level();
    if (q) next.set("q", q); else next.delete("q");
    if (lv) next.set("lv", String(lv)); else next.delete("lv");
    if (area) next.set("area", area); else next.delete("area");
    if (area && region !== "*") next.set("region", region === "" ? "-" : region); else next.delete("region");
    if (status !== "all") next.set("done", status); else next.delete("done");
    next.delete("pick");
    const query = next.toString();
    history.replaceState(history.state, "", location.pathname + (query ? `?${query}` : ""));
  }

  // 위쪽 "체크할 캐릭터" 줄.
  function paintWho() {
    const box = root.querySelector("[data-quest-who]");
    const myLevel = root.querySelector("[data-quest-mylevel]");
    myLevel.hidden = !character?.level;
    if (character?.level) myLevel.textContent = `Lv.${character.level} 넣기`;
    root.querySelector("[data-quest-status]").hidden = !checkable();
    if (!isLoggedIn()) {
      box.innerHTML = `<div class="qc-who-bar ym-glass is-empty"><span class="qc-who-face is-guest">?</span><span class="qc-who-copy"><b>로그인하면 캐릭터마다 깬 퀘스트를 체크할 수 있어요</b><small>지금은 퀘스트 정보만 볼 수 있어요.</small></span><button type="button" class="catalog-pill-button" data-quest-login>로그인</button></div>`;
      return;
    }
    if (!character) {
      box.innerHTML = `<div class="qc-who-bar ym-glass is-empty"><button type="button" class="qc-add-char is-big" data-quest-quickstart aria-label="계정·캐릭터 만들기" title="계정·캐릭터 만들기"><i aria-hidden="true"></i></button><span class="qc-who-copy"><b>캐릭터를 만들면 깬 퀘스트를 체크할 수 있어요</b><small>+ 를 눌러 계정과 캐릭터를 한 번에 만들어 보세요.</small></span><a class="catalog-pill-button" href="/characters/">캐릭터 관리</a></div>`;
      return;
    }
    // 직업을 알면 그 직업이 깰 수 있는 퀘스트 전체(검색어·레벨과 상관없이) 중 깬 수, 모르면 지금 조건의 퀘스트 중 깬 수.
    const jobBased = byJob();
    const total = jobBased ? Number(job.total) || 0 : counts ? Object.values(counts).reduce((a, b) => a + Number(b), 0) : 0;
    const done = jobBased ? Number(job.done) || 0 : Object.values(doneCounts).reduce((a, b) => a + Number(b), 0);
    const ratio = total ? Math.round(done / total * 1000) / 10 : 0;
    const jobName = jobDisplayName(jobRecord(character)) || character.job || "";
    const caption = jobBased ? `${jobName} 퀘스트` : "지금 조건의 퀘스트";
    const noJob = boardReady === true && jobReady === true && !job.known
      ? `<a class="qc-who-nojob" href="/characters/">직업을 정하면 그 직업이 깰 수 있는 퀘스트만 셀 수 있어요</a>` : "";
    box.innerHTML = `<div class="qc-who-bar ym-glass"><span class="qc-who-face">${charFace(character)}</span><span class="qc-who-copy"><small>체크할 캐릭터</small><b>${escapeHtml(character.name)}</b><span class="qc-who-meta"><span>Lv.${escapeHtml(formatCount(character.level ?? 0))}</span>${charJob(character)}</span>${noJob}</span>
      ${boardReady === true ? `<span class="qc-who-progress${jobBased ? " is-job" : ""}" title="${jobBased ? `${escapeHtml(jobName)}이(가) 깰 수 있는 퀘스트 전체 중 깬 개수(검색어·레벨과 상관없음)` : "지금 조건(검색어·레벨)의 퀘스트 중 깬 개수"}"><small class="qc-who-cap">${escapeHtml(caption)}</small><span class="qc-who-num"><b>${escapeHtml(formatCount(done))}</b><small>/ ${escapeHtml(formatCount(total))} 깸</small></span><span class="qc-who-gauge"><i style="width:${ratio}%"></i></span></span>` : ""}
      <label class="qc-who-switch"><span>다른 캐릭 선택</span><select data-quest-who-select>${characters.map(c => `<option value="${escapeHtml(c.id)}"${c.id === character.id ? " selected" : ""}>${escapeHtml(c.name)} · Lv.${escapeHtml(formatCount(c.level ?? 0))}</option>`).join("")}</select></label></div>`;
  }

  function choose(id) {
    character = characters.find(c => c.id === id) ?? null;
    writeStore(localStorage, PICK_KEY, character?.id ?? "");
    if (!character) status = "all";
    page = 0; syncAddress(); paintWho(); void load();
  }

  function paintMl() {
    const button = root.querySelector("[data-quest-ml]");
    if (!button) return;
    button.hidden = mlReady === false;
    button.classList.toggle("is-on", ml);
    button.setAttribute("aria-pressed", String(ml));
  }

  // 큰 지역 탭 + 그 안의 지역 칩. 캐릭터를 골랐으면 깬 개수와 막대를 함께 보인다.
  function paintAreas() {
    const showDone = checkable(), jobBased = byJob();
    // 직업 기준이면 "깬/그 직업이 깰 수 있는 수"와 전체 개수를 함께, 하나도 못 깨면 "대상 아님".
    const tag = x => !showDone ? `<small>${formatCount(x.total)}</small>`
      : !jobBased ? `<small>${formatCount(x.done)}<i>/</i>${formatCount(x.total)}</small>`
      : x.can ? `<small>${formatCount(x.canDone)}<i>/</i>${formatCount(x.can)}${x.can < x.total ? `<em title="이 지역 전체 퀘스트">전체 ${formatCount(x.total)}</em>` : ""}</small>`
      : `<small class="qc-cant">대상 아님<em>전체 ${formatCount(x.total)}</em></small>`;
    const bar = x => { const [d, n] = jobBased ? [x.canDone, x.can] : [x.done, x.total]; return showDone && n ? `<span class="qc-area-gauge"><i style="width:${Math.round(d / n * 1000) / 10}%"></i></span>` : ""; };
    const state = x => showDone && (jobBased ? x.can && x.canDone >= x.can : x.total && x.done >= x.total) ? " is-clear" : jobBased && showDone && !x.can ? " is-locked" : "";
    const box = root.querySelector("[data-quest-areas]"), chips = root.querySelector("[data-quest-regions]");
    root.querySelector("[data-quest-status]").innerHTML = STATUS.map(([key, label]) => `<button type="button" class="qc-status-btn${status === key ? " is-on" : ""}" data-quest-status-pick="${key}" aria-pressed="${status === key}">${label}</button>`).join("")
      + (checkable() && jobReady === true && job.known ? `<button type="button" class="qc-mine${mine ? " is-on" : ""}" data-quest-mine aria-pressed="${mine}" title="${escapeHtml(jobDisplayName(jobRecord(character)) || character.job || "")}이(가) 깰 수 있는 퀘스트만 보기"><i aria-hidden="true"></i>내 직업만</button>` : "");
    if (!areas) { box.innerHTML = ""; chips.innerHTML = ""; return; }
    const sum = key => areas.reduce((a, x) => a + x[key], 0);
    const all = { total: sum("total"), done: sum("done"), can: sum("can"), canDone: sum("canDone") };
    const shown = area && !areas.some(x => x.id === area) ? [...areas, { id: area, name: [...QUEST_AREAS, OTHER_AREA].find(x => x.id === area)?.name ?? area, total: 0, done: 0, can: 0, canDone: 0, regions: [] }] : areas;
    const focused = box.contains(document.activeElement) ? document.activeElement.dataset.questArea ?? null : null;
    box.innerHTML = `<div class="qc-area-row"><button type="button" class="qc-area${area ? "" : " is-on"}" data-quest-area="" aria-pressed="${!area}"><span>모든 지역</span>${tag(all)}${bar(all)}</button>${shown.map((x, i) => `<button type="button" class="qc-area${area === x.id ? " is-on" : ""}${state(x)}" data-quest-area="${escapeHtml(x.id)}" aria-pressed="${area === x.id}" style="--i:${i}"><span>${escapeHtml(x.name)}</span>${tag(x)}${bar(x)}</button>`).join("")}</div>`;
    if (focused != null) box.querySelector(`[data-quest-area="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
    const row = box.querySelector(".qc-area-row"), on = row.querySelector(".is-on");
    if (on && row.scrollWidth > row.clientWidth && (on.offsetLeft < row.scrollLeft || on.offsetLeft + on.offsetWidth > row.scrollLeft + row.clientWidth)) row.scrollLeft = on.offsetLeft - 16;
    const current = areas.find(x => x.id === area);
    if (!area || !current) { chips.innerHTML = ""; return; }
    const list = current.regions.slice();
    if (region !== "*" && !list.some(r => r.name === region)) list.push({ name: region, total: 0, done: 0, can: 0, canDone: 0 });
    const chipFocus = chips.contains(document.activeElement) ? document.activeElement.dataset.questRegion ?? null : null;
    chips.innerHTML = `<div class="catalog-filter-row" role="group" aria-label="${escapeHtml(current.name)} 지역">${boardReady === false ? "" : `<button type="button" class="catalog-filter-chip${region === "*" ? " is-on" : ""}" data-quest-region="*" aria-pressed="${region === "*"}">${escapeHtml(current.name)} 전체${tag(current)}</button>`}${list.map(r => `<button type="button" class="catalog-filter-chip${region === r.name ? " is-on" : ""}${state(r)}" data-quest-region="${escapeHtml(r.name)}" aria-pressed="${region === r.name}">${r.name === "" ? "지역 없음" : escapeHtml(r.name)}${tag(r)}</button>`).join("")}</div>`;
    if (chipFocus != null) chips.querySelector(`[data-quest-region="${CSS.escape(chipFocus)}"]`)?.focus({ preventScroll: true });
  }

  async function board(regions) {
    const supabase = await getSupabase();
    const args = { p_query: search.value.trim(), p_regions: regions, p_level: level(), p_page: page, p_character_id: character?.id ?? null, p_status: character ? status : "all" };
    // sql/114 이후: 메랜 퀘스트만. 114 실행 전이면 인자를 빼고 다시 부른다.
    if (mlReady !== false && jobReady !== false) {
      const result = await supabase.rpc("catalog_quest_board", { ...args, p_my_job: mine, p_mapleland: ml });
      if (!(result.error && missingFunction(result.error))) {
        if (!result.error) { mlReady = true; jobReady = true; }
        return result;
      }
      mlReady = false; paintMl();
    }
    if (jobReady === false) return supabase.rpc("catalog_quest_board", args);
    // sql/093 이후: 내 직업만 거르기. 093 실행 전이면 인자를 빼고 다시 부른다.
    const result = await supabase.rpc("catalog_quest_board", { ...args, p_my_job: mine });
    if (result.error && missingFunction(result.error)) {
      const old = await supabase.rpc("catalog_quest_board", args);
      if (!old.error) jobReady = false;
      return old;
    }
    if (!result.error) jobReady = true;
    return result;
  }
  async function load() {
    const request = ++loadId;
    chains.clear();
    recentDone.clear();
    const list = root.querySelector("[data-quest-list]");
    list.innerHTML = `<p class="empty">퀘스트를 찾는 중입니다.</p>`;
    root.querySelectorAll(".catalog-pager button").forEach(b => b.disabled = true);
    let result = null, regionsSent = [];
    if (boardReady !== false) {
      regionsSent = questRegionFilter(areas, area, region);
      // 기타는 표에 없는 지역이라 먼저 지역별 개수를 받아 온다.
      if (regionsSent === null) {
        const first = await board([]);
        if (!root.isConnected || request !== loadId) return;
        if (!first.error) { areas = first.data?.job_known ? questAreas(first.data?.regions, first.data?.done_regions, first.data?.job_regions ?? {}, first.data?.job_done_regions ?? {}) : questAreas(first.data?.regions, first.data?.done_regions); regionsSent = questRegionFilter(areas, area, region) ?? []; }
        else regionsSent = [];
      }
      result = await board(regionsSent);
      if (!root.isConnected || request !== loadId) return;
      if (result.error && missingFunction(result.error)) { boardReady = false; result = null; }
      else if (!result.error) boardReady = true;
    }
    // sql/090 실행 전: 예전 목록 함수(지역 하나만 거르기, 체크 없음).
    if (!result) {
      // 예전 함수는 지역 하나만 거를 수 있어, 큰 지역을 고르면 그 안의 첫 지역을 고른다.
      if (area && region === "*") {
        const first = (areas?.find(x => x.id === area)?.regions ?? [])[0]?.name ?? QUEST_AREAS.find(x => x.id === area)?.regions[0];
        if (first != null) { region = first; syncAddress(); }
      }
      result = await catalogRpc("catalog_search_quests", { p_query: search.value.trim(), p_region: area && region !== "*" ? (region === "" ? "-" : region) : "", p_level: level(), p_page: page });
      if (!root.isConnected || request !== loadId) return;
    }
    const note = root.querySelector("[data-quest-note]");
    note.textContent = boardReady === false ? "지역 묶음으로 보기와 깬 퀘스트 체크는 준비 중이에요(sql/090 실행 필요). 지금은 지역 하나씩만 볼 수 있어요." : "";
    note.hidden = !note.textContent;
    if (result.error) { list.innerHTML = `<p class="empty">${escapeHtml(catalogError(result.error))}</p>`; return; }
    counts = result.data?.regions ?? {};
    doneCounts = result.data?.done_regions ?? {};
    job = { known: jobReady === true && result.data?.job_known === true, total: result.data?.job_total ?? null, done: result.data?.job_done ?? null };
    jobCounts = result.data?.job_regions ?? {};
    jobDoneCounts = { ...(result.data?.job_done_regions ?? {}) };
    areas = job.known ? questAreas(counts, doneCounts, jobCounts, jobDoneCounts) : questAreas(counts, doneCounts);
    paintAreas();
    paintWho();
    rows = result.data?.rows ?? [];
    const total = result.data?.total ?? 0;
    const label = `${level() ? `Lv.${level()}에 받을 수 있는 ` : ""}${checkable() && status !== "all" ? `${status === "done" ? "깬" : "안 깬"} ` : ""}퀘스트`;
    const chained = rows.some(r => r.chain_root != null);
    root.querySelector("[data-quest-count]").textContent = chained ? `${label} 카드 ${formatCount(total)}장 중 ${rows.length}장 · 이어지는 퀘스트는 한 카드로 묶었어요` : `${label} ${formatCount(total)}개 중 ${rows.length}개`;
    root.querySelector("[data-page]").textContent = `${page + 1} / ${Math.max(1, Math.ceil(total / 24))}`;
    root.querySelector("[data-prev]").disabled = page === 0;
    root.querySelector("[data-next]").disabled = (page + 1) * 24 >= total;
    // 지역 여러 개를 함께 볼 때는 지역이 바뀔 때마다 제목을 넣는다(서버가 고른 지역 순서로 돌려준다).
    const grouped = boardReady === true && regionsSent.length > 1;
    let last = null;
    // 캐릭터 칩 칸 폭: 내 캐릭터 수에 맞춰(칩 34px + 간격 4px, 5명 넘으면 더보기 자리). 최소는 레벨 조정·+ 버튼 폭. 2026-12-09 사용자 요청.
    const ctx = chipCtx();
    if (ctx && !ctx.empty) {
      const n = Math.min(ctx.characters.length, CHIP_SHOW);
      list.style.setProperty("--qc-chip-w", `${Math.max(132, 16 + n * 38 - 4 + (ctx.characters.length > CHIP_SHOW || n > 1 ? 46 : 0))}px`);
    } else list.style.setProperty("--qc-chip-w", "132px");
    list.innerHTML = rows.length ? rows.map((q, index) => {
      const key = q.region ?? "";
      let head = "";
      if (grouped && key !== last) {
        last = key;
        const r = areas?.flatMap(x => x.regions).find(x => x.name === key);
        const t = byJob() ? r?.can ?? 0 : Number(counts[key] ?? 0), d = byJob() ? r?.canDone ?? 0 : Number(doneCounts[key] ?? 0);
        head = `<h3 class="qc-group-head"><span>${key ? escapeHtml(key) : "지역 없음"}</span><small>${checkable() ? `${formatCount(d)} / ${formatCount(t)} 깸` : `${formatCount(t)}개`}</small></h3>`;
      }
      return head + (q.chain_root != null ? chainCell(q, index, checkable(), openChains.has(q.chain_root) ? chains.get(q.chain_root) ?? null : undefined, busy, false, null, chipCtx()) : questCard(q, index, checkable(), chipCtx()));
    }).join("") : `<p class="empty">${byJob() && mine && area && areas?.find(x => x.id === area)?.can === 0 ? `이 지역 퀘스트는 ${escapeHtml(jobDisplayName(jobRecord(character)) || character.job || "이 직업")} 대상이 아니에요. "내 직업만"을 끄면 모두 볼 수 있어요.` : checkable() && status === "done" ? "이 조건에서 깬 퀘스트가 아직 없어요." : checkable() && status === "todo" ? "이 조건의 퀘스트를 모두 깼어요!" : level() ? "이 레벨에 받을 수 있는 퀘스트가 없어요. 레벨을 비우거나 바꿔 보세요." : "검색 결과가 없습니다."}</p>`;
    decorateStars(list);
    for (const q of rows) if (q.chain_root != null && openChains.has(q.chain_root)) void loadChain(q.chain_root);
    void fillStartMaps(root, rows);
  }

  // 펼친 연속 퀘스트 묶음의 퀘스트 목록을 불러온다(검색어·레벨에 맞는 퀘스트는 표시용으로 hit).
  async function loadChain(rid) {
    if (chains.has(rid)) return;
    const request = loadId;
    chains.set(rid, null);
    const supabase = await getSupabase();
    const result = await supabase.rpc("catalog_quest_chain", { p_root: rid, p_character_id: checkable() ? character.id : null, p_query: search.value.trim(), p_level: level() });
    if (!root.isConnected || request !== loadId) return;
    const members = Array.isArray(result.data) ? result.data : [];
    chains.set(rid, result.error ? { error: catalogError(result.error) } : byJob() && mine ? members.filter(m => m.ok !== false) : members);
    repaintChain(rid);
  }
  function repaintChain(rid, focusSid = null, popSid = null, focusChar = null) {
    const cell = root.querySelector(`[data-chain="${rid}"]`), q = rows.find(r => r.chain_root === rid);
    if (!cell || !q) return;
    const focusToggle = cell.querySelector("[data-chain-toggle]") === document.activeElement;
    const index = Number(cell.style.getPropertyValue("--i")) || 0;
    cell.outerHTML = chainCell(q, index, checkable(), openChains.has(rid) ? chains.get(rid) ?? null : undefined, busy, true, popSid, chipCtx());
    const fresh = root.querySelector(`[data-chain="${rid}"]`);
    if (focusSid != null) fresh?.querySelector(`[data-quest-check="${focusSid}"]${focusChar ? `[data-char="${focusChar}"]` : ":not([data-char])"}`)?.focus({ preventScroll: true });
    else if (focusToggle) fresh?.querySelector("[data-chain-toggle]")?.focus({ preventScroll: true });
  }
  function toggleChain(rid) {
    if (openChains.has(rid)) openChains.delete(rid); else openChains.add(rid);
    sfx("tick");
    repaintChain(rid);
    if (openChains.has(rid)) void loadChain(rid);
  }

  // 체크 켜고 끄기: 화면을 먼저 바꾸고 저장, 실패하면 되돌린다. 연속 퀘스트 묶음 안의 체크는 퀘스트마다 따로 저장한다.
  async function toggle(button) {
    const sid = Number(button.dataset.questCheck);
    const cell = button.closest("[data-chain]");
    const rid = cell ? Number(cell.dataset.chain) : null;
    const list = rid != null ? chains.get(rid) : null;
    const member = Array.isArray(list) ? list.find(m => m.source_id === sid) : null;
    const q = rid != null ? rows.find(r => r.chain_root === rid) : rows.find(r => r.source_id === sid);
    if (!q || !character || button.disabled || (rid != null && !member)) return;
    const who = characters.find(c => c.id === button.dataset.char) ?? character;
    const key = `${who.id}:${sid}`;
    if (busy.has(key)) return;
    // 기준 캐릭터(위 줄)가 아닌 캐릭터는 칩만 바꾼다(개수·거르기는 기준 캐릭터 것).
    const mainWho = who.id === character.id;
    const setOf = () => doneSets ? doneSets.get(who.id) ?? doneSets.set(who.id, new Set()).get(who.id) : null;
    const target = member ?? q;
    const done = mainWho ? !target.done : !setOf()?.has(sid);
    if (done) recentDone.add(key);
    const paintChips = value => root.querySelectorAll(`.qc-cchip[data-quest-check="${sid}"][data-char="${who.id}"]`).forEach(chip => { chip.classList.toggle("is-done", value); chip.classList.toggle("just-done", value); chip.setAttribute("aria-pressed", String(value)); });
    const apply = (value, pop) => {
      if (value) setOf()?.add(sid); else setOf()?.delete(sid);
      if (!mainWho) { if (member) repaintChain(rid, sid, null, who.id); else paintChips(value); return; }
      target.done = value;
      const key = q.region ?? "", step = value ? 1 : -1;
      // 지역 탭 숫자는 검색·레벨에 맞는 퀘스트만 센다(묶음은 첫 퀘스트의 지역).
      if (!member || member.hit) {
        doneCounts[key] = Math.max(0, Number(doneCounts[key] ?? 0) + step);
        if (job.known && target.ok !== false) jobDoneCounts[key] = Math.max(0, Number(jobDoneCounts[key] ?? 0) + step);
      }
      if (doneByCharacter) doneByCharacter.set(who.id, Math.max(0, (doneByCharacter.get(who.id) ?? 0) + step));
      // 직업 기준 개수(sql/093)도 함께 올리고 내린다(다른 직업 퀘스트는 세지 않음).
      if (job.known && target.ok !== false) job.done = Math.max(0, Number(job.done ?? 0) + step);
      areas = job.known ? questAreas(counts, doneCounts, jobCounts, jobDoneCounts) : questAreas(counts, doneCounts);
      if (member) {
        q.chain_done = Math.max(0, Number(q.chain_done ?? 0) + step);
        if (member.hit) q.chain_hit_done = Math.max(0, Number(q.chain_hit_done ?? 0) + step);
        q.done = q.chain_done >= q.chain_size;
        const next = list.find(m => !m.done);
        q.next = next ? { source_id: next.source_id, name: next.name, min_level: next.min_level, region: next.region } : null;
        repaintChain(rid, sid, pop ? sid : null, button.dataset.char ?? null);
      } else {
        paintChips(value);
        const one = button.closest(".qc-cell");
        one?.classList.toggle("is-done", value);
        one?.classList.toggle("just-done", value);
        button.setAttribute("aria-pressed", String(value));
        button.setAttribute("aria-label", `${q.name} ${value ? "깬 것 취소" : "깼어요"}`);
        button.title = value ? "깬 퀘스트예요. 누르면 취소해요." : "깼으면 눌러 주세요";
      }
      paintAreas(); paintWho();
      root.querySelectorAll(".qc-group-head").forEach(head => {
        const name = head.querySelector("span").textContent;
        const k = name === "지역 없음" ? "" : name;
        const r = areas?.flatMap(x => x.regions).find(x => x.name === k);
        if (k === key) head.querySelector("small").textContent = byJob() ? `${formatCount(r?.canDone ?? 0)} / ${formatCount(r?.can ?? 0)} 깸` : `${formatCount(doneCounts[k] ?? 0)} / ${formatCount(counts[k] ?? 0)} 깸`;
      });
    };
    busy.add(key);
    button.disabled = true;
    if (done) { sfx("check"); burstAt(button, undefined, 14, 0.6); } else sfx("tick");
    apply(done, done);
    const supabase = await getSupabase();
    const result = done
      ? await supabase.from("character_catalog_quests").insert({ character_id: who.id, quest_source_id: sid })
      : await supabase.from("character_catalog_quests").delete().eq("character_id", who.id).eq("quest_source_id", sid);
    busy.delete(key);
    if (!root.isConnected) return;
    // 이미 체크돼 있던 것(다른 탭에서 먼저 체크)은 성공으로 본다.
    const failed = result.error && !(done && result.error.code === "23505");
    const same = !member || chains.get(rid) === list;
    if (failed) notify(`체크를 저장하지 못했어요. ${translateDbError(result.error)}`, "error");
    if (member) {
      if (failed && same) apply(!done, false);
      else if (same) { const focused = document.activeElement?.dataset?.questCheck === String(sid); repaintChain(rid, focused ? sid : null, null, focused ? document.activeElement.dataset.char ?? null : null); }
      return;
    }
    if (button.isConnected) button.disabled = false;
    if (failed && same && button.isConnected) apply(!done, false);
  }

  root.addEventListener("change", event => { if (event.target.matches("[data-quest-who-select]")) { sfx("tick"); choose(event.target.value); } });
  const reload = () => { clearTimeout(timer); ++loadId; page = 0; timer = setTimeout(() => { if (root.isConnected) { syncAddress(); void load(); } }, 300); };
  search.addEventListener("input", reload);
  levelInput.addEventListener("input", reload);
  root.addEventListener("click", event => {
    const check = event.target.closest("[data-quest-check]");
    if (check) { event.preventDefault(); void toggle(check); return; }
    const levelFix = event.target.closest("[data-quest-levels]");
    if (levelFix) {
      const num = v => v === "" || v == null ? null : Number(v);
      sfx("tick");
      openLevelEditor(characters, { need: { min: num(levelFix.dataset.min), max: num(levelFix.dataset.max), name: levelFix.dataset.name }, onDone: () => void refreshCharacters() });
      return;
    }
    if (event.target.closest("[data-quest-quickstart]")) { event.preventDefault(); sfx("tick"); void openQuickStart({ onDone: () => void refreshCharacters() }); return; }
    const chipMore = event.target.closest("[data-chip-more]");
    if (chipMore) {
      const sid = chipMore.dataset.chipMore, open = !openChips.has(sid);
      if (open) openChips.add(sid); else openChips.delete(sid);
      sfx("tick");
      root.querySelectorAll(`.qc-cchips[data-chips="${sid}"]`).forEach(box => {
        box.classList.toggle("is-open", open);
        const btn = box.querySelector("[data-chip-more]");
        btn.setAttribute("aria-expanded", String(open));
        btn.dataset.label ??= btn.textContent; btn.dataset.tip ??= btn.title;
        btn.textContent = open ? "접기" : btn.dataset.label; btn.title = open ? "접기" : btn.dataset.tip;
      });
      return;
    }
    const chainHead = event.target.closest("[data-chain-toggle]");
    if (chainHead) { toggleChain(Number(chainHead.closest("[data-chain]").dataset.chain)); return; }
    const chainRetry = event.target.closest("[data-chain-retry]");
    if (chainRetry) { const rid = Number(chainRetry.closest("[data-chain]").dataset.chain); chains.delete(rid); repaintChain(rid); void loadChain(rid); return; }
    if (event.target.closest("[data-quest-login]")) { requireLogin("퀘스트를 캐릭터별로 체크하려면 로그인해 주세요."); return; }
    if (event.target.closest("[data-quest-mylevel]") && character?.level) { levelInput.value = String(character.level); sfx("tick"); clearTimeout(timer); page = 0; syncAddress(); void load(); return; }
    if (event.target.closest("[data-quest-ml]")) { ml = !ml; try { localStorage.setItem(ML_KEY, ml ? "1" : "0"); } catch { /* 저장 못 해도 이 화면에선 바뀜 */ } paintMl(); chains.clear(); page = 0; sfx("tick"); clearTimeout(timer); void load(); return; }
    if (event.target.closest("[data-quest-mine]")) { mine = !mine; try { localStorage.setItem(MINE_KEY, mine ? "1" : "0"); } catch { /* 저장 못 해도 이 화면에선 바뀜 */ } chains.clear(); page = 0; paintAreas(); sfx("tick"); clearTimeout(timer); void load(); return; }
    const statusPick = event.target.closest("[data-quest-status-pick]");
    if (statusPick) { status = statusPick.dataset.questStatusPick; page = 0; syncAddress(); paintAreas(); sfx("tick"); clearTimeout(timer); void load(); return; }
    const areaPick = event.target.closest("[data-quest-area]");
    if (areaPick) { area = areaPick.dataset.questArea; region = "*"; page = 0; syncAddress(); paintAreas(); sfx("tick"); clearTimeout(timer); void load(); return; }
    const chip = event.target.closest("[data-quest-region]");
    if (chip) { region = chip.dataset.questRegion; page = 0; syncAddress(); paintAreas(); sfx("tick"); clearTimeout(timer); void load(); return; }
    if (event.target.closest("[data-prev]")) page = Math.max(0, page - 1);
    else if (event.target.closest("[data-next]")) page++;
    else if (event.target.closest("[data-quest-refresh]")) { clearCatalogCache(); page = 0; }
    else return;
    clearTimeout(timer); void load();
  });

  paintWho();
  async function refreshCharacters(reloadList = true) {
    const loaded = await loadCharacters();
    if (!root.isConnected) return;
    characters = loaded.list;
    doneSets = loaded.sets ?? null;
    doneByCharacter = doneSets ? new Map([...doneSets].map(([id, s]) => [id, s.size])) : null;
    // 고르기 판 없이(2026-12-07) 지난번 캐릭터 → 대표 → 레벨 높은 순 첫 캐릭터를 기준으로 연다. 바꾸려면 "다른 캐릭 선택".
    const saved = readStore(localStorage, PICK_KEY);
    character = characters.find(c => c.id === saved) ?? characters[0] ?? null;
    paintWho();
    if (reloadList) { clearTimeout(timer); page = 0; await load(); }
  }
  if (isLoggedIn()) await refreshCharacters(false);
  await load();
}

// 보상 아이템 그림(max개까지, 넘치면 "…"), 2개 이상이면 귀퉁이 ×개수. 목록 줄·펼친 단계 카드 공용. 2026-12-10
function rewardFaces(q, max, more = Math.max(0, (q.reward_count ?? 0) - (q.rewards?.length ?? 0))) {
  const rewardName = x => `${x.n ?? "아이템"}${x.c > 1 ? ` ×${x.c}` : ""}`;
  const shownItems = (q.rewards ?? []).slice(0, max), restItems = (q.rewards ?? []).slice(max);
  const restTip = [...restItems.map(rewardName), more ? `외 ${formatCount(more)}개` : ""].filter(Boolean).join(", ");
  return shownItems.map(x => `<span class="qc-face"${rewardTipAttrs(x)} aria-label="${escapeHtml(rewardName(x))}">${apiImage("item", x.i, x.v, "qc-entry-image", 28) || initial(x.n)}${x.c > 1 ? `<b>×${escapeHtml(formatCount(x.c))}</b>` : ""}</span>`).join("")
    + (restTip ? `<span class="qc-face is-more" data-cond-tip="${escapeHtml(String(q.source_id))}" data-cond-kind="rewards" data-cond-name="${escapeHtml(q.name ?? "")}" tabindex="0" aria-label="보상 전체 보기: ${escapeHtml(restTip)}">…</span>` : "");
}

function questCard(q, index, checkable = false, chips = null) {
  const jobs = questJobText(q.jobs, 3);
  const more = Math.max(0, (q.reward_count ?? 0) - (q.rewards?.length ?? 0));
  const pills = [q.reward_exp ? `<span class="qc-pill is-exp">EXP ${escapeHtml(formatCount(q.reward_exp))}</span>` : "", q.reward_meso ? `<span class="qc-pill is-meso">${escapeHtml(formatCount(q.reward_meso))} 메소</span>` : ""].join("");
  // 보상 아이템은 3개까지 그림, 넘치면 "…"(마우스를 올리면 나머지 이름). 2026-12-09 사용자 요청.
  // 2개 이상 주는 아이템은 그림 귀퉁이에 ×개수, 보상 묶음 앞에 "보상" 꼬리표(조건과 색으로 구분). 2026-12-10 사용자 요청.
  const items = rewardFaces(q, 3, more);
  const done = checkable && q.done;
  return `<div class="qc-cell${checkable && !chips ? " has-check" : ""}${chips ? " has-chips" : ""}${done ? " is-done" : ""}${q.ok === false ? " is-other-job" : ""}" style="--i:${Math.min(index, 16)}"><a class="qc-card ym-glass" href="${questHref(q)}">
    <span class="qc-card-top"><span class="qc-lv">${escapeHtml(levelText(q))}</span>${npcTag(q.start_npc)}${regionHtml(q)}${q.chain ? `<span class="qc-chain-mark" title="이어지는 퀘스트가 있어요" aria-label="연속 퀘스트">연속</span>` : ""}${q.ok === false ? `<span class="qc-other-job" title="고른 캐릭터의 직업으로는 깰 수 없어요">다른 직업</span>` : ""}</span>
    <h2 title="${escapeHtml(q.name)}">${escapeHtml(q.name)}</h2><span class="qc-card-break" aria-hidden="true"></span>
    ${jobs ? `<span class="qc-card-jobs" title="${escapeHtml(jobs)} 전용">${escapeHtml(jobs)} 전용</span>` : ""}
    <span class="qc-card-foot has-tag"><span class="qc-goal-tag is-reward" aria-hidden="true">보상</span><span class="qc-card-pills">${pills || `<span class="qc-pill">보상 수치 미제공</span>`}</span>${items ? `<span class="qc-card-faces">${items}</span>` : ""}</span>
    ${conditionFaces(q)}
  </a>${chips ? charChips(q, chips) : checkable ? checkButton(q, done) : ""}</div>`;
}

// 저장 중(busy)인 체크는 disabled 대신 aria-busy 로 둔다(다시 그린 뒤에도 초점을 옮길 수 있게, 중복 클릭은 busy 로 막는다).
function checkButton(q, done, disabled = false) {
  return `<button type="button" class="qc-check" data-quest-check="${escapeHtml(String(q.source_id))}" aria-pressed="${!!done}" aria-label="${escapeHtml(q.name)} ${done ? "깬 것 취소" : "깼어요"}" title="${done ? "깬 퀘스트예요. 누르면 취소해요." : "깼으면 눌러 주세요"}"${disabled ? ` aria-busy="true"` : ""}>${CHECK_SVG}</button>`;
}

// 연속 퀘스트 묶음 카드(sql/091): 첫 퀘스트의 지역에 한 장. 누르면 한 줄 전체로 펼쳐져 단계 카드가 나온다.
// members: undefined = 접힘, null = 불러오는 중, 배열 = 목록, { error } = 실패.
function chainCell(q, index, checkable, members, busy, quiet = false, popSid = null, chips = null) {
  const open = members !== undefined, rid = q.chain_root, size = Number(q.chain_size ?? 0);
  const done = checkable ? Math.min(size, Number(q.chain_done ?? 0)) : 0, allDone = checkable && size > 0 && done >= size;
  const [lo, hi] = q.chain_levels ?? [];
  const lv = lo == null ? "레벨 제한 없음" : hi == null || lo === hi ? `Lv.${formatCount(lo)}` : `Lv.${formatCount(lo)}~${formatCount(hi)}`;
  const filtered = q.chain_hits != null && Number(q.chain_hits) < size;
  // 진행 줄: 퀘스트 하나에 칸 하나(깬 수만큼 초록, 다음 칸은 빛남). 로그인 전에는 회색 칸만.
  const segs = Array.from({ length: size }, (_, i) => `<i class="${i < done ? "is-done" : checkable && i === done ? "is-next" : ""}"></i>`).join("");
  const count = checkable ? `<span class="qc-chain-count"><b>${escapeHtml(formatCount(done))}</b>/${escapeHtml(formatCount(size))}</span>` : `<span class="qc-chain-count">${escapeHtml(formatCount(size))}개</span>`;
  const track = `<span class="qc-chain-track" role="img" aria-label="${checkable ? `${size}개 중 ${done}개 깸` : `퀘스트 ${size}개`}"><span class="qc-chain-segs" style="--n:${size}">${segs}</span>${count}</span>`;
  const next = !checkable ? "" : q.next
    ? `<span class="qc-chain-next"><small>다음</small><b>${escapeHtml(q.next.name ?? "")}</b>${q.next.min_level != null ? `<em>Lv.${escapeHtml(formatCount(q.next.min_level))}</em>` : ""}</span>`
    : `<span class="qc-chain-next is-clear"><b>모두 깼어요</b></span>`;
  const head = `<button type="button" class="qc-card qc-chain-card${open ? "" : " ym-glass"}" data-chain-toggle aria-expanded="${open}" aria-controls="qc-chain-${rid}">
    <span class="qc-card-top"><span class="qc-lv">${escapeHtml(lv)}</span>${open ? "" : npcTag(q.start_npc)}${regionHtml(q)}<span class="qc-chain-badge"><i aria-hidden="true"></i>연속 ${escapeHtml(formatCount(size))}</span>${q.ok === false ? `<span class="qc-other-job" title="고른 캐릭터의 직업으로는 깰 수 없어요">다른 직업</span>` : ""}</span>
    <span class="qc-chain-title"><b title="${escapeHtml(q.name)}">${escapeHtml(q.name)}</b><small>외 ${escapeHtml(formatCount(Math.max(0, size - 1)))}개 이어짐</small></span>
    ${track}${open ? "" : next}${filtered ? `<span class="qc-chain-hits">조건에 맞는 퀘스트 ${escapeHtml(formatCount(q.chain_hits))}개</span>` : ""}
    <span class="qc-chain-open"><span>${open ? "접기" : "단계 보기"}</span><i class="qc-chain-caret" aria-hidden="true"></i></span>
  </button>`;
  const body = open ? `<div class="qc-chain-body" id="qc-chain-${rid}">${chainBody(members, checkable, q.region ?? "", busy, filtered, popSid, chips)}</div>` : "";
  return `<div class="qc-cell qc-chain-cell${open ? " is-open ym-glass" : ""}${allDone ? " is-done" : ""}${quiet ? " is-static" : ""}${q.ok === false ? " is-other-job" : ""}" data-chain="${rid}" style="--i:${Math.min(index, 16)}">${head}${body}</div>`;
}

// 펼친 묶음: 단계마다 카드 한 장(갈래는 같은 카드 안에). 안 깬 퀘스트는 크게, 깬 퀘스트는 작은 알약으로 접는다.
function chainBody(members, checkable, region, busy, filtered, popSid, chips = null) {
  if (members === null) return `<p class="qc-chain-wait">단계를 불러오는 중이에요.</p>`;
  if (!Array.isArray(members)) return `<p class="qc-chain-wait">${escapeHtml(members?.error ?? "불러오지 못했어요.")} <button type="button" class="mo-ghost" data-chain-retry>다시 불러오기</button></p>`;
  const steps = [];
  for (const m of members) { const last = steps[steps.length - 1]; if (last && last.step === m.step) last.list.push(m); else steps.push({ step: m.step, list: [m] }); }
  const nextStep = checkable ? steps.findIndex(({ list }) => list.some(m => !m.done)) : -1;
  const pill = (m, i) => `<span class="qc-cm-pill${m.source_id === popSid ? " just-done" : ""}"><b class="qc-cm-pill-step">${i + 1}</b><a href="${questHref(m)}" title="${escapeHtml(m.name)}">${escapeHtml(m.name)}</a>${checkButton(m, true, busyQuest(busy, m.source_id))}</span>`;
  // 다 깬 단계는 맨 위 한 줄에 작은 알약으로만 모은다.
  const cleared = checkable ? steps.map((x, i) => ({ ...x, i })).filter(({ list }) => list.every(m => m.done)) : [];
  const strip = cleared.length ? `<li class="qc-chain-cleared"><span class="qc-chain-cleared-head"><span class="qc-chain-dot" aria-hidden="true">${CHECK_SVG}</span>깬 퀘스트 ${escapeHtml(formatCount(cleared.reduce((n, x) => n + x.list.length, 0)))}개</span><span class="qc-chain-donelist">${cleared.flatMap(({ list, i }) => list.map(m => pill(m, i))).join("")}</span></li>` : "";
  const cards = steps.map(({ list }, i) => {
    const todo = checkable ? list.filter(m => !m.done) : list, done = checkable ? list.filter(m => m.done) : [];
    if (checkable && !todo.length) return "";
    return `<li class="qc-chain-step${i === nextStep ? " is-next" : ""}" style="--i:${Math.min(i, 12)}">
      <span class="qc-chain-stephead"><span class="qc-chain-dot" aria-hidden="true">${i + 1}</span><span class="qc-chain-steplabel">${i === nextStep ? `다음 · ${i + 1}단계` : `${i + 1}단계`}${list.length > 1 ? ` · ${list.length}갈래` : ""}</span></span>
      ${todo.map(m => chainMember(m, checkable, region, busy, filtered, chips)).join("")}
      ${done.length ? `<span class="qc-chain-donelist">${done.map(m => pill(m, i)).join("")}</span>` : ""}
    </li>`;
  }).join("");
  return `<ol class="qc-chain-steps">${strip}${cards || `<li class="qc-chain-allclear">이 연속 퀘스트를 모두 깼어요!</li>`}</ol>`;
}
// 펼친 단계 카드의 보상 줄(sql/109 전에는 EXP 만): 초록 "보상" 꼬리표·EXP·메소·아이템 그림. 2026-12-10 사용자 제보.
function cmReward(m) {
  const items = Array.isArray(m.rewards) ? rewardFaces(m, 4) : "";
  const pills = [m.reward_exp ? `<span class="qc-pill is-exp">EXP ${escapeHtml(formatCount(m.reward_exp))}</span>` : "", m.reward_meso ? `<span class="qc-pill is-meso">${escapeHtml(formatCount(m.reward_meso))} 메소</span>` : ""].join("");
  if (!pills && !items) return "";
  return `<span class="qc-card-foot has-tag qc-cm-reward"><span class="qc-goal-tag is-reward" aria-hidden="true">보상</span>${pills ? `<span class="qc-card-pills">${pills}</span>` : ""}${items ? `<span class="qc-card-faces">${items}</span>` : ""}</span>`;
}
function chainMember(m, checkable, region, busy, filtered, chips = null) {
  const other = (m.region ?? "") !== region;
  const sub = [m.start_npc?.n ? escapeHtml(m.start_npc.n) : "", other ? `<em>${escapeHtml(m.region || "지역 없음")}</em>` : ""].filter(Boolean).join(" · ");
  return `<div class="qc-cm${filtered && m.hit ? " is-hit" : ""}">
    <span class="qc-cm-face">${m.start_npc ? npcImage(m.start_npc, 30) || initial(m.start_npc.n) : initial(m.name)}</span>
    <a class="qc-cm-link" href="${questHref(m)}"><b title="${escapeHtml(m.name)}">${escapeHtml(m.name)}</b><small><span class="qc-cm-lv">${escapeHtml(levelText(m))}</span>${sub ? ` · ${sub}` : ""}</small>${Array.isArray(m.conditions) ? conditionFaces(m, 4) : ""}${cmReward(m)}</a>
    ${chips ? charChips(m, chips) : checkable ? checkButton(m, false, busyQuest(busy, m.source_id)) : ""}</div>`;
}

// 퀘스트 상세.
async function renderDetail(root, slug, { push = false } = {}) {
  root.innerHTML = `<section class="catalog-page qc-detail-page"><div class="catalog-detail-actions"><a class="catalog-back-link" href="/quests/">← 퀘스트 목록</a><span class="catalog-detail-actions-gap"></span></div><div data-quest-detail><p class="empty">퀘스트 정보를 불러오는 중입니다.</p></div></section>`;
  const result = await catalogRpc("catalog_quest_detail", /^\d+$/.test(slug) ? { p_source_id: Number(slug) } : { p_id: slug });
  if (!root.isConnected) return;
  const slot = root.querySelector("[data-quest-detail]");
  const actions = root.querySelector(".catalog-detail-actions");
  if (result.error || !result.data?.quest) { slot.innerHTML = `<p class="empty">${result.error ? escapeHtml(catalogError(result.error)) : `퀘스트 번호 ${escapeHtml(slug)}을(를) 찾을 수 없습니다. 목록에서 다시 찾아 주세요.`}</p>`; return; }
  const { quest: q, conditions = [], rewards = [], prerequisites = [], next_quests: next = [], start_map: startMap = null, end_map: endMap = null } = result.data;
  syncDetailAddress(root, q, push);
  const jobs = questJobGroups(q.jobs);
  const region = [q.region_group, q.region].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(" › ");
  slot.innerHTML = `<header class="qc-hero ym-glass">
      <div class="qc-hero-copy"><span class="qc-hero-region">${escapeHtml(region || "지역 미제공")}</span>
        <h1>${escapeHtml(q.name)}${q.source === "operator" ? ` <span class="ym-badge is-gold qc-edited" title="관리자가 고친 정보가 있어요">고친 정보</span>` : ""}</h1>
        <div class="qc-hero-tags"><span class="qc-lv is-big">${escapeHtml(levelText(q))}</span>${jobs.length ? jobs.map(name => `<span class="ym-badge qc-job">${escapeHtml(name)}</span>`).join("") : `<span class="ym-badge is-gain qc-job">모든 직업</span>`}<span class="qc-number">퀘스트 번호 ${escapeHtml(String(q.source_id))}</span></div>
        <div class="qc-hero-check" data-quest-done-slot></div>
      </div>
      <div class="qc-npc-flow">${npcCard(q.start_npc, "시작", startMap, q.start_map)}<span class="qc-flow-arrow" aria-hidden="true"></span>${npcCard(q.end_npc ?? q.start_npc, "완료", endMap ?? (q.end_map ? null : startMap), q.end_map ?? q.start_map, !q.end_npc && !!q.start_npc)}</div>
    </header>
    <div class="qc-body">
      <section class="qc-panel ym-glass qc-goal"><h2><span class="qc-panel-icon" aria-hidden="true">!</span>완료 조건</h2>${conditions.length ? `<ul class="qc-entries">${conditions.map((x, i) => entryRow(x, i, true)).join("")}</ul>` : `<p class="qc-empty-note">모을 아이템이나 잡을 몬스터가 없어요. NPC에게 말을 걸거나 정해진 일을 하면 끝나요.</p>`}</section>
      <section class="qc-panel ym-glass qc-reward"><h2><span class="qc-panel-icon is-gold" aria-hidden="true">★</span>보상</h2>
        <div class="qc-reward-stats">${rewardStat("경험치", q.reward_exp, "is-exp")}${rewardStat("메소", q.reward_meso, "is-meso")}${rewardStat("인기도", q.reward_fame, "is-fame")}</div>
        ${rewards.length ? rewardGroups(q.reward_method, rewards) : `<p class="qc-empty-note">보상 아이템은 없어요.</p>`}
      </section>
    </div>
    ${storyPanel(q)}
    ${chainPanel(q, prerequisites, next)}
    <p class="hint qc-foot-hint">퀘스트 정보는 공개된 게임 자료를 바탕으로 정리한 참고값이에요. 메이플랜드와 다를 수 있어요.</p>`;
  void mountDetailCheck(slot.querySelector("[data-quest-done-slot]"), q);
  slot.querySelector(".qc-hero-tags")?.insertAdjacentHTML("beforeend", `<span data-money-star-slot="${escapeHtml(String(q.source_id))}"></span>`);
  decorateStars(slot);
  actions.insertAdjacentHTML("beforeend", `<button type="button" class="catalog-pill-button" data-quest-refresh>새로 확인</button>`);
  actions.querySelector("[data-quest-refresh]").addEventListener("click", () => { clearCatalogCache(); void renderDetail(root, String(q.source_id)); });
  void canReviewCatalog().then(allowed => {
    if (!allowed || !actions.isConnected || !slot.isConnected) return;
    actions.insertAdjacentHTML("beforeend", `<button type="button" class="catalog-history-button" data-open-history>변경 이력</button><button type="button" class="catalog-pill-button" data-edit-quest>퀘스트 수정</button><button type="button" class="catalog-pill-button" data-edit-quest-items>조건·보상 수정</button><button type="button" class="catalog-pill-button qc-delete-button" data-delete-quest>퀘스트 삭제</button><a class="catalog-pill-button" href="/quest-trash/">삭제한 퀘스트</a><a class="catalog-pill-button" href="/quest-review/">퀘스트 검토함</a><a class="catalog-pill-button" href="/quest-levels/">시작 레벨 확인</a>`);
    mountHistoryDialog(actions.querySelector("[data-open-history]"), q.id, "quest", q.name);
    const reload = () => { clearCatalogCache(); void renderDetail(root, String(q.source_id)); };
    actions.querySelector("[data-edit-quest]").addEventListener("click", () => openQuestEditor(root, q, reload));
    actions.querySelector("[data-edit-quest-items]").addEventListener("click", () => openQuestItemsEditor(root, q, conditions, rewards, saved => {
      sfx("check");
      notify(`조건 ${saved.conditions}개·보상 ${saved.rewards}개로 고쳐 공개했어요.`, "success");
      reload();
    }));
    actions.querySelector("[data-delete-quest]").addEventListener("click", () => openQuestDelete(root, q, () => {
      notify(`${q.name}을(를) 퀘스트 정보에서 숨겼어요.`, "success", { label: "삭제한 퀘스트 보기", onClick: () => { location.href = "/quest-trash/"; } });
      // 지운 퀘스트 주소는 뒤로가기에 남기지 않고 목록으로 바꾼다(라우터가 탭 제목·메뉴도 다시 맞춘다).
      history.replaceState(null, "", "/quests/");
      window.dispatchEvent(new PopStateEvent("popstate"));
    }));
  });
}

// 상세의 "깼어요" 버튼: 목록에서 고른 캐릭터(이 기기에 기억)로 체크한다. 로그인 전·캐릭터를 안 골랐거나 sql/090 전이면 안내만.
// 상세 화면: 내 캐릭터마다 깬 체크(2026-12-10 사용자 요청). 받을 수 있는 캐릭터는 크게, 레벨·직업이 안 맞는 캐릭터는 접어 둔다.
async function mountDetailCheck(box, q) {
  if (!box || !isLoggedIn()) return;
  const loaded = await loadCharacters();
  if (!box.isConnected) return;
  if (loaded.error || !loaded.sets) { if (loaded.tableReady === false) return; box.innerHTML = `<p class="hint">캐릭터 체크를 불러오지 못했어요.</p>`; return; }
  const list = loaded.list, sets = loaded.sets, busy = new Set();
  if (!list.length) { box.innerHTML = `<a class="qc-done-link" href="/characters/">캐릭터를 등록하면 깬 퀘스트를 체크할 수 있어요</a>`; return; }
  const num = Number(q.source_id);
  const ok = new Set(eligible(q, list).map(c => c.id));
  const why = c => c.level == null ? "레벨 미입력" : q.min_level != null && c.level < q.min_level ? "레벨 부족" : q.max_level != null && c.level > q.max_level ? "레벨 초과" : "다른 직업";
  let open = false;
  const card = c => {
    const done = sets.get(c.id)?.has(num) ?? false, can = ok.has(c.id);
    return `<button type="button" class="qc-dchk${done ? " is-done" : ""}${can ? "" : " is-other"}" data-dchk="${escapeHtml(c.id)}" aria-pressed="${done}" style="${jobStyle(jobRecord(c))}"${busy.has(c.id) ? ` aria-busy="true"` : ""} aria-label="${escapeHtml(c.name)} ${done ? "깬 것 취소" : "깼어요"}">
      <span class="qc-cchip-face">${charFace(c)}</span><span class="qc-dchk-text"><b>${escapeHtml(c.name)}</b><small>Lv.${escapeHtml(formatCount(c.level ?? 0))}${can ? "" : ` · ${why(c)}`}</small></span><span class="qc-done-box" aria-hidden="true">${CHECK_SVG}</span></button>`;
  };
  const paint = () => {
    const mine = list.filter(c => ok.has(c.id)), rest = list.filter(c => !ok.has(c.id));
    const doneN = list.filter(c => sets.get(c.id)?.has(num)).length;
    box.innerHTML = `<div class="qc-dchk-head"><b>내 캐릭터</b><small>깬 캐릭터 ${formatCount(doneN)}/${formatCount(list.length)}</small></div>
      <div class="qc-dchk-list">${mine.length ? mine.map(card).join("") : `<span class="qc-dchk-none">이 퀘스트를 받을 수 있는 캐릭터가 없어요</span>`}${open ? rest.map(card).join("") : ""}${rest.length ? `<button type="button" class="qc-cchip-more qc-dchk-more" data-dchk-more aria-expanded="${open}">${open ? "접기" : `다른 캐릭터 ${formatCount(rest.length)}명`}</button>` : ""}</div>`;
  };
  paint();
  const supabase = await getSupabase();
  box.addEventListener("click", async event => {
    if (event.target.closest("[data-dchk-more]")) { open = !open; paint(); box.querySelector("[data-dchk-more]")?.focus({ preventScroll: true }); return; }
    const button = event.target.closest("[data-dchk]");
    if (!button) return;
    const id = button.dataset.dchk;
    if (busy.has(id)) return;
    const set = sets.get(id) ?? sets.set(id, new Set()).get(id), next = !set.has(num);
    if (next) set.add(num); else set.delete(num);
    busy.add(id); paint();
    const fresh = box.querySelector(`[data-dchk="${CSS.escape(id)}"]`);
    fresh?.focus({ preventScroll: true });
    if (next) { sfx("check"); if (fresh) burstAt(fresh, undefined, 18, 0.8); } else sfx("tick");
    const result = next
      ? await supabase.from("character_catalog_quests").insert({ character_id: id, quest_source_id: num })
      : await supabase.from("character_catalog_quests").delete().eq("character_id", id).eq("quest_source_id", num);
    busy.delete(id);
    if (!box.isConnected) return;
    if (result.error && !(next && result.error.code === "23505")) { if (next) set.delete(num); else set.add(num); notify(`체크를 저장하지 못했어요. ${translateDbError(result.error)}`, "error"); }
    paint();
    box.querySelector(`[data-dchk="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  });
}

// 수정창의 NPC 칸: 그림 · 번호 · 이름 · 맵 번호
function npcFields(side, label, npc, map) {
  return `<fieldset class="qc-edit-npc"><legend>${label} NPC</legend>
    <span class="qc-edit-npc-face" data-npc-face="${side}">${npc ? npcImage(npc, 48) || initial(npc.n) : initial("?")}</span>
    <label class="field"><span>NPC 번호</span><input name="${side}Npc" type="number" inputmode="numeric" min="1" value="${npc?.id ?? ""}" placeholder="비우면 미제공" /></label>
    <label class="field"><span>NPC 이름</span><input name="${side}Name" maxlength="100" value="${escapeHtml(npc?.n ?? "")}" placeholder="예: 조교 챙" /></label>
    <label class="field"><span>맵 번호</span><input name="${side}Map" type="number" inputmode="numeric" min="1" value="${map ?? ""}" placeholder="비우면 미제공" /></label>
  </fieldset>`;
}

function npcCard(npc, role, map, mapNumber, same = false) {
  const place = map ? `<a class="qc-npc-map" href="/maps/${encodeURIComponent(String(map.source_id))}/">${mapIcon(map.source_id)}${escapeHtml(map.name)}${map.street_name && map.street_name !== map.name ? `<small>${escapeHtml(map.street_name)}</small>` : ""}</a>` : mapNumber ? `<span class="qc-npc-map is-plain">${mapIcon(mapNumber)}맵 ${escapeHtml(String(mapNumber))}</span>` : "";
  return `<div class="qc-npc-card${role === "완료" ? " is-end" : ""}"><span class="qc-npc-role">${role}</span>${npc?.id ? `<a class="qc-npc-link" href="/npcs/${encodeURIComponent(String(npc.id))}/" title="${escapeHtml(npc.n ?? "NPC")} 정보 보기">` : ""}<span class="qc-npc-portrait">${npc ? npcImage(npc, 64) || initial(npc.n) : initial("?")}</span><strong>${escapeHtml(npc?.n ?? "미제공")}</strong>${npc?.id ? `<small class="qc-npc-more">NPC 정보 →</small></a>` : ""}${same ? `<small class="hint">시작과 같음</small>` : ""}${place}</div>`;
}

function rewardStat(label, value, tone) {
  if (value == null || Number(value) === 0) return "";
  return `<div class="qc-stat ${tone}"><span>${label}</span><strong>${Number(value) > 0 && tone === "is-fame" ? "+" : ""}${escapeHtml(formatCount(value))}</strong></div>`;
}

// 보상 묶음: 게임 원본 대조로 항목마다 r(그중 하나)이 붙어 있으면 늘 받는 것과 그중 하나를 나눠 보인다.
// r이 하나도 없으면(원본 대조 전 자료) 예전처럼 퀘스트의 보상 방식 하나로 보인다.
function rewardGroups(method, rewards) {
  const group = (m, list, start) => `<p class="qc-method"><span class="ym-badge is-gold">${escapeHtml(METHOD[m]?.[0] ?? "보상 아이템")}</span> ${escapeHtml(METHOD[m]?.[1] ?? "")}</p><ul class="qc-entries is-reward${m === "fixed" || m === "always" ? "" : " is-choice"}">${list.map((x, i) => entryRow(x, start + i, false)).join("")}</ul>`;
  const note = rewards.some(x => x.j) ? `<p class="qc-reward-note">직업(또는 성별)에 맞는 보상만 받아요.</p>` : "";
  return note + rewardList(method, rewards, group);
}

function rewardList(method, rewards, group) {
  const pick = rewards.filter(x => x.r);
  if (!pick.length || pick.length === rewards.length) return group(method, rewards, 0);
  const always = rewards.filter(x => !x.r);
  return group("always", always, 0) + group(method === "select" ? "select" : "random", pick, always.length);
}

function entryRow(x, index, goal) {
  const part = entryParts(x, 44);
  const name = part.href ? `<a href="${part.href}">${escapeHtml(part.name)}</a>` : `<span>${escapeHtml(part.name)}</span>`;
  const verb = goal ? (part.kind === "monster" ? "물리치기" : "모으기") : "";
  return `<li class="qc-entry is-${part.kind}" style="--i:${Math.min(index, 16)}"${!goal && part.kind === "item" ? rewardTipAttrs(x) : ""}><span class="qc-entry-art">${part.art || initial(part.name)}</span><span class="qc-entry-copy"><b>${name}</b><small>${goal ? `${part.kind === "monster" ? "몬스터" : "아이템"} ${verb}` : part.kind === "monster" ? "몬스터" : "아이템"}${part.level != null ? ` · Lv.${escapeHtml(formatCount(part.level))}` : ""}${!goal && x.j ? " · 맞는 직업만" : ""}${part.href ? "" : " · 도감 미등록"}</small></span><span class="qc-entry-count" aria-label="${formatCount(x.c ?? 1)}${part.kind === "monster" ? "마리" : "개"}">×${escapeHtml(formatCount(x.c ?? 1))}</span></li>`;
}

function storyPanel(q) {
  const parts = [["받기 전", q.start_text], ["진행 중", q.progress_text], ["완료하면", q.complete_text]].filter(([, text]) => text);
  if (!parts.length) return "";
  return `<section class="qc-panel ym-glass qc-story"><h2><span class="qc-panel-icon" aria-hidden="true">✎</span>퀘스트 안내</h2><ol class="qc-story-steps">${parts.map(([label, text], i) => `<li style="--i:${i}"><span class="qc-story-label">${label}</span><p>${escapeHtml(text)}</p></li>`).join("")}</ol></section>`;
}

function chainPanel(q, prerequisites, next) {
  if (!prerequisites.length && !next.length) return "";
  const link = r => `<a class="qc-chain-link" href="${questHref(r)}"><b>${escapeHtml(r.name)}</b><small>${r.min_level != null ? `Lv.${escapeHtml(formatCount(r.min_level))}` : "레벨 제한 없음"}</small></a>`;
  return `<section class="qc-panel ym-glass qc-chain"><h2><span class="qc-panel-icon" aria-hidden="true">⇢</span>연속 퀘스트</h2><div class="qc-chain-flow">
    <div class="qc-chain-col"><span class="qc-chain-label">먼저 끝낼 퀘스트</span>${prerequisites.length ? prerequisites.map(link).join("") : `<span class="qc-chain-none">없음</span>`}</div>
    <span class="qc-flow-arrow" aria-hidden="true"></span>
    <div class="qc-chain-col is-current"><span class="qc-chain-label">지금 퀘스트</span><span class="qc-chain-link is-current"><b>${escapeHtml(q.name)}</b><small>${escapeHtml(levelText(q))}</small></span></div>
    <span class="qc-flow-arrow" aria-hidden="true"></span>
    <div class="qc-chain-col"><span class="qc-chain-label">다음 퀘스트</span>${next.length ? next.map(link).join("") : `<span class="qc-chain-none">없음</span>`}</div>
  </div></section>`;
}

function syncDetailAddress(root, q, push = false) {
  const path = questHref(q);
  if (push && location.pathname !== path) history.pushState(history.state, "", path);
  else if (location.pathname !== path) history.replaceState(history.state, "", path + location.search);
  const title = `메랜 ${q.name} 퀘스트 — 조건·보상 | Your Maple`;
  root.dataset.docTitle = title;
  document.title = title;
  const canonical = document.querySelector('link[rel="canonical"]');
  if (canonical) canonical.href = `https://yourmaple.kr${path}`;
}

// 관리자 퀘스트 수정: 이름·레벨·보상 수치, 시작·완료 NPC와 맵·지역(sql/080). 저장하면 이 퀘스트는 "관리자"가 되어 다시 등록해도 고친 칸이 그대로 남는다.
function openQuestEditor(root, q, onSaved) {
  const dialog = document.createElement("dialog");
  dialog.className = "catalog-history-dialog map-edit-dialog qc-edit-dialog";
  dialog.setAttribute("aria-labelledby", "quest-edit-title");
  const num = (name, label, value, extra = "") => `<label class="field"><span>${label}</span><input name="${name}" type="number" inputmode="numeric" value="${value ?? ""}" placeholder="비우면 미제공" ${extra} /></label>`;
  dialog.innerHTML = `<form method="dialog"><header class="catalog-history-dialog-head"><div><span class="ym-chip">퀘스트 수정</span><h2 id="quest-edit-title">${escapeHtml(q.name)}</h2></div><button type="button" class="mo-ghost" data-close aria-label="퀘스트 수정 닫기">닫기 ×</button></header>
    <label class="field"><span>퀘스트 이름</span><input name="name" required maxlength="200" value="${escapeHtml(q.name)}" /></label>
    <div class="qc-edit-grid">${num("min", "최소 레벨", q.min_level, 'min="1" max="300"')}${num("max", "최대 레벨", q.max_level, 'min="1" max="300"')}${num("exp", "보상 경험치", q.reward_exp, 'min="0"')}${num("meso", "보상 메소", q.reward_meso)}${num("fame", "보상 인기도", q.reward_fame, 'min="-10000" max="10000"')}</div>
    ${npcFields("start", "시작", q.start_npc, q.start_map)}${npcFields("end", "완료", q.end_npc, q.end_map)}
    <label class="field"><span>지역</span><input name="region" maxlength="100" value="${escapeHtml(q.region ?? "")}" placeholder="예: 루디브리엄" /></label>
    <p class="hint" data-status role="status"></p><div class="map-edit-actions"><button type="button" class="mo-ghost" data-close>취소</button><button type="submit" class="catalog-pill-button" data-save>저장</button></div></form>`;
  root.append(dialog);
  const form = dialog.querySelector("form"), status = dialog.querySelector("[data-status]");
  const read = name => { const v = form[name].value.trim(); return v === "" ? null : Number(v); };
  const values = () => ({ name: form.name.value.trim(), min: read("min"), max: read("max"), exp: read("exp"), meso: read("meso"), fame: read("fame") });
  const places = () => ({ sid: read("startNpc"), sn: form.startName.value.trim(), sm: read("startMap"), eid: read("endNpc"), en: form.endName.value.trim(), em: read("endMap"), region: form.region.value.trim() });
  const original = JSON.stringify(values()), originalPlaces = JSON.stringify(places());
  const placesDirty = () => JSON.stringify(places()) !== originalPlaces;
  const dirty = () => JSON.stringify(values()) !== original || placesDirty();
  // NPC 번호를 적으면 옆 그림이 바로 바뀐다(이름은 직접 적음).
  form.addEventListener("input", event => {
    const side = event.target.name === "startNpc" ? "start" : event.target.name === "endNpc" ? "end" : null;
    if (!side) return;
    const id = read(`${side}Npc`);
    const face = dialog.querySelector(`[data-npc-face="${side}"]`);
    const keep = side === "start" ? q.start_npc : q.end_npc;
    face.innerHTML = Number.isInteger(id) && id > 0 ? npcImage({ id, v: keep?.id === id ? keep.v : null }, 48) || initial("?") : initial("?");
  });
  const close = () => { if (dirty() && !window.confirm("고친 내용을 저장하지 않고 닫을까요?")) return; dialog.close(); };
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.addEventListener("cancel", event => { event.preventDefault(); close(); });
  dialog.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", close));
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const v = values();
    const bad = (field, message) => { status.textContent = message; form[field].focus(); };
    if (!v.name) return bad("name", "퀘스트 이름을 적어 주세요.");
    for (const key of ["min", "max", "exp", "meso", "fame"]) if (v[key] != null && !Number.isInteger(v[key])) return bad(key, "숫자는 정수로 적어 주세요.");
    if ((v.min != null && (v.min < 1 || v.min > 300)) || (v.max != null && (v.max < 1 || v.max > 300))) return bad(v.min != null && (v.min < 1 || v.min > 300) ? "min" : "max", "레벨은 1~300 사이로 적어 주세요.");
    if (v.min != null && v.max != null && v.min > v.max) return bad("max", "최대 레벨이 최소 레벨보다 작아요.");
    if (v.exp != null && v.exp < 0) return bad("exp", "경험치는 0 이상으로 적어 주세요.");
    const p = places();
    for (const [id, nameField, idField, mapField, map, label] of [[p.sid, p.sn, "startNpc", "startMap", p.sm, "시작"], [p.eid, p.en, "endNpc", "endMap", p.em, "완료"]]) {
      if (id != null && (!Number.isInteger(id) || id < 1 || id > 1_000_000_000)) return bad(idField, `${label} NPC 번호는 1 이상 정수로 적어 주세요.`);
      if (id == null && nameField) return bad(idField, `${label} NPC 이름을 쓰려면 NPC 번호도 적어 주세요.`);
      if (map != null && (!Number.isInteger(map) || map < 1 || map > 2_000_000_000)) return bad(mapField, `${label} 맵 번호는 1 이상 정수로 적어 주세요.`);
    }
    if (!dirty()) { dialog.close(); return; }
    const save = dialog.querySelector("[data-save]");
    save.disabled = true;
    status.textContent = "저장하는 중입니다.";
    const client = await getSupabase();
    const args = { p_id: q.id, p_version: q.version, p_name: v.name, p_min_level: v.min, p_max_level: v.max, p_reward_exp: v.exp, p_reward_meso: v.meso, p_reward_fame: v.fame };
    // NPC·맵·지역을 고쳤을 때만 sql/080 의 칸이 늘어난 함수를 부른다(080 실행 전에도 나머지 수정은 된다).
    if (placesDirty()) Object.assign(args, {
      p_start_npc: p.sid == null ? null : { id: p.sid, n: p.sn || null }, p_end_npc: p.eid == null ? null : { id: p.eid, n: p.en || null },
      p_start_map: p.sm, p_end_map: p.em, p_region: p.region || null,
    });
    const result = await client.rpc("catalog_quest_edit_save", args);
    if (!dialog.isConnected) return;
    save.disabled = false;
    if (result.error) {
      status.textContent = result.error.code === "40001" ? "다른 곳에서 먼저 고쳤어요. 닫고 새로 확인한 뒤 다시 고쳐 주세요." : result.error.code === "42501" ? "퀘스트를 고칠 권한이 없습니다."
        : placesDirty() && /Could not find the function|schema cache|does not exist/i.test(result.error.message || "") ? "NPC·맵을 고치려면 sql/080을 먼저 실행해 주세요." : catalogError(result.error);
      return;
    }
    dialog.close();
    sfx("check");
    notify(`${v.name} 퀘스트 정보를 고쳐 공개했어요.`, "success");
    onSaved();
  });
  dialog.showModal();
  form.name.focus();
  form.name.select();
}
