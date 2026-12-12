// 돈 되는 퀘스트(2026-12-12 사용자 요청, sql/116): 내가 고른 퀘스트마다 아직 안 깬 캐릭터와, 그 퀘스트로 더 벌 수 있는 메소를 한눈에 본다.
// 1회 수익·걸리는 시간은 사용자가 적는다(안 적으면 그 숫자는 보이지 않음). 깬 체크는 퀘스트 정보와 같은 표(sql/090)를 쓴다.
import { getSupabase } from "../supabase-client.js";
import { catalogRpc } from "../catalog-api.js";
import { catalogImage, mountCatalogImageFallback } from "../catalog-image.js";
import { escapeHtml, formatCount } from "../format.js";
import { notify } from "../toast.js";
import { burstAt, sfx } from "../effects.js";
import { showGuestPreview } from "../guest-preview.js";
import { translateDbError } from "../db-error.js";
import { jobRecord, jobStyle } from "../job-label.js";
import { eligible, loadCharacters } from "../quest-characters.js";
import { addMoneyQuest, loadMoneyQuests, removeMoneyQuest, updateMoneyQuest } from "../money-quests-store.js";
import { mesoShort, minutesText, moneyTotal, questMoney, readMinutes, readProfit, sortMoney } from "../money-quest-calc.js";

import { loadRecommendations } from "../money-quest-recommendations.js";
import { canReviewCatalog } from "../catalog-review.js";

const API = "https://maplestory.io/api";
const SORT_KEY = "ym-money-quest-sort";
const SORTS = [{ id: "hour", label: "시간당 순" }, { id: "remain", label: "남은 수익 순" }, { id: "added", label: "넣은 순" }];
const CHECK_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const readStore = key => { try { return localStorage.getItem(key); } catch { return null; } };
const writeStore = (key, value) => { try { localStorage.setItem(key, value); } catch { /* 이번 화면에서만 기억 */ } };
const safeVersion = v => /^[a-z]{3}\/\d{1,4}$/.test(String(v ?? "").toLowerCase()) ? String(v).toLowerCase() : "";
const npcFace = npc => {
  if (!npc?.id) return `<b class="mq-initial">${escapeHtml([...(npc?.n ?? "?")][0] ?? "?")}</b>`;
  const urls = [...new Set([safeVersion(npc.v), "gms/83", "kms/284"].filter(Boolean))].map(v => `${API}/${v}/npc/${encodeURIComponent(npc.id)}/icon`);
  return catalogImage(urls[0], "mq-npc-image", 40).replace("<img data-catalog-image", `<img data-catalog-image data-alts="${urls.slice(1).join(" ")}"`);
};
const levelText = q => q.min_level == null && q.max_level == null ? "레벨 제한 없음"
  : q.max_level == null ? `Lv.${formatCount(q.min_level)}~` : q.min_level == null ? `~Lv.${formatCount(q.max_level)}`
  : `Lv.${formatCount(q.min_level)}~${formatCount(q.max_level)}`;
const charFace = c => c.face_url ? `<img src="${escapeHtml(c.face_url)}" alt="" />` : `<b>${escapeHtml([...(c.name ?? "?")][0] ?? "?")}</b>`;
const meso = v => `${mesoShort(v)} 메소`;

export async function render(root) {
  root.innerHTML = `<section class="mq-page">
    <header class="mq-head">
      <span class="mq-head-art" aria-hidden="true"><img src="img/meso-bundle.png" alt="" /></span>
      <div><h1>돈 되는 퀘스트</h1><p>내가 고른 퀘스트를 <b>아직 안 깬 캐릭터</b>와 <b>더 벌 수 있는 메소</b>로 한눈에 봐요.</p></div>
    </header>
    <section class="mq-recommend ym-glass" data-recommend><p>추천 퀘스트를 불러오는 중이에요.</p></section>
    <div class="mq-sum" data-sum></div>
    <div class="mq-tools ym-glass">
      <div class="mq-find">
        <label class="mq-find-box"><span class="ym-search-icon" aria-hidden="true"></span><input type="search" data-find placeholder="퀘스트 이름으로 찾아 넣기" autocomplete="off" aria-label="퀘스트 이름으로 찾아 넣기" aria-controls="mq-found" /></label>
        <div class="mq-found" id="mq-found" data-found hidden></div>
      </div>
      <div class="mq-sorts" role="group" aria-label="정렬" data-sorts></div>
    </div>
    <div class="mq-list" data-list><p class="empty">불러오는 중이에요.</p></div>
  </section>`;
  const guest = showGuestPreview(root, "로그인하고 돈 되는 퀘스트 보기");

  let sort = SORTS.some(s => s.id === readStore(SORT_KEY)) ? readStore(SORT_KEY) : "hour";
  let saved = [], quests = new Map(), characters = [], sets = new Map();
  const openDone = new Set(), busy = new Set(), justDone = new Set();
  let ready = true;
  let recommendations = [], recommendationReady = true, recommendationError = null, reviewer = false;
  // 추천이 많으면 내 목록이 한참 아래로 밀려서 처음엔 6개만(2026-12-12)
  const REC_SHOW = window.matchMedia?.("(max-width: 560px)").matches ? 3 : 6;
  let recAll = false;
  const adding = new Set();
  const list = root.querySelector("[data-list]");

  const paintSorts = () => {
    root.querySelector("[data-sorts]").innerHTML = SORTS.map(s => `<button type="button" class="ym-chip${s.id === sort ? " is-on" : ""}" data-sort="${s.id}" aria-pressed="${s.id === sort}">${s.label}</button>`).join("");
  };

  const paintRecommendations = () => {
    const box = root.querySelector("[data-recommend]");
    const have = new Set(saved.map(r => r.quest_source_id));
    box.innerHTML = `<header class="mq-rec-head"><div><span class="ym-badge">PICK</span><h2>추천 퀘스트부터 시작해요</h2></div>${reviewer ? '<a class="ym-chip" href="/money-quest-admin/">추천 관리</a>' : ""}</header>
      <p class="mq-note">판매할 만한 보상을 기준으로 골랐어요. 수익은 보상 시세에서 재료비를 뺀 값으로 직접 적어 주세요.</p>
      ${!recommendationReady ? '<p class="mq-note">추천 목록은 운영 설정 후 열립니다. 직접 검색해서 넣는 기능은 그대로 쓸 수 있어요.</p>'
      : recommendationError ? '<p class="mq-note">추천을 불러오지 못했어요. <button type="button" class="ym-chip" data-rec-retry>다시 불러오기</button></p>'
      : !recommendations.length ? '<p class="mq-note">운영자가 추천 퀘스트를 준비하고 있어요.</p>'
      : `<div class="mq-rec-grid">${(recAll ? recommendations : recommendations.slice(0, REC_SHOW)).map(r => {
        const sid = Number(r.quest_source_id), added = have.has(sid);
        const rewards = (r.reward_items || []).slice(0,3).map(i => `<span>${escapeHtml(i.n || "보상 아이템")}${i.c > 1 ? ` ×${escapeHtml(i.c)}` : ""}</span>`).join("");
        return `<article class="mq-rec-card"><small>${escapeHtml(levelText(r))}${r.region ? ` · ${escapeHtml(r.region)}` : ""}</small><a href="/quests/${sid}/"><strong>${escapeHtml(r.name)}</strong></a><p>${escapeHtml(r.note)}</p>${r.prerequisites?.length ? '<small>선행 퀘스트가 있어요 · 상세에서 확인</small>' : ""}<div class="mq-rec-rewards">${rewards}${r.reward_method === "random" ? '<span>무작위 보상</span>' : ""}</div><button type="button" class="ym-chip${added ? " is-on" : ""}" ${guest ? 'data-login-open' : `data-rec-add="${sid}"`}${added || adding.has(sid) ? " disabled" : ""}>${added ? "✓ 내 목록에 있음" : adding.has(sid) ? "추가 중…" : "+ 내 목록에 추가"}</button></article>`;
      }).join("")}</div>${recommendations.length > REC_SHOW ? `<button type="button" class="mq-rec-more" data-rec-more aria-expanded="${recAll}">${recAll ? "추천 접기" : `추천 ${recommendations.length - REC_SHOW}개 더 보기`}</button>` : ""}`}`;
  };

  // 줄마다 계산에 쓰는 값: 받을 수 있는 캐릭터 중 안 깬 캐릭터 수
  const rowOf = (row, order) => {
    const q = quests.get(row.quest_source_id);
    const can = q ? eligible(q, characters) : [];
    const todo = can.filter(c => !sets.get(c.id)?.has(row.quest_source_id));
    return { ...row, order, q, can, todo, left: todo.length };
  };

  const paintSum = rows => {
    const sum = root.querySelector("[data-sum]");
    if (!rows.length) { sum.innerHTML = ""; return; }
    const t = moneyTotal(rows);
    const tile = (cls, label, value, note) => `<div class="mq-stat ${cls}"><small>${label}</small><strong>${value}</strong>${note ? `<span>${note}</span>` : ""}</div>`;
    sum.innerHTML = [
      tile("is-gold", "더 벌 수 있는 메소", t.priced ? escapeHtml(meso(t.remain)) : "—", t.priced ? `1회 수익을 적은 퀘스트 ${formatCount(t.priced)}개 기준` : "퀘스트마다 1회 수익을 적어 주세요"),
      tile("is-time", "다 깨는 데 걸리는 시간", t.timed ? escapeHtml(minutesText(t.minutes) || "0분") : "—", t.perHour ? `평균 시간당 ${escapeHtml(meso(t.perHour))}` : t.timed ? `시간을 적은 퀘스트 ${formatCount(t.timed)}개 기준` : "걸리는 시간을 적으면 보여요"),
      tile("is-left", "남은 칸", `${formatCount(t.slots)}<em>번</em>`, `퀘스트 ${formatCount(rows.length)}개 × 안 깬 캐릭터`),
    ].join("");
  };

  const card = (row, index) => {
    const { q, can, todo } = row, sid = row.quest_source_id;
    const m = questMoney(row);
    const name = q?.name ?? `퀘스트 ${sid}`;
    const done = can.filter(c => !todo.includes(c));
    const allDone = q && can.length > 0 && !todo.length;
    const chip = (c, isDone) => `<button type="button" class="mq-char${isDone ? " is-done" : ""}${justDone.has(`${c.id}:${sid}`) ? " is-pop" : ""}" data-char="${escapeHtml(c.id)}" data-sid="${sid}" aria-pressed="${isDone}" style="${jobStyle(jobRecord(c))}"${busy.has(`${c.id}:${sid}`) ? ` aria-busy="true"` : ""} aria-label="${escapeHtml(c.name)} ${escapeHtml(name)} ${isDone ? "깬 것 취소" : "깼어요"}">
        <span class="mq-char-face">${charFace(c)}</span><span class="mq-char-text"><b>${escapeHtml(c.name)}</b><small>Lv.${escapeHtml(formatCount(c.level ?? 0))}</small></span><span class="mq-char-box" aria-hidden="true">${CHECK_SVG}</span></button>`;
    const open = openDone.has(sid);
    const chars = !q ? `<p class="mq-note">이 퀘스트를 퀘스트 정보에서 찾지 못했어요. 빼고 다시 넣어 주세요.</p>`
      : !characters.length ? `<p class="mq-note"><a href="/characters/">캐릭터를 등록</a>하면 안 깬 캐릭터가 보여요.</p>`
      : !can.length ? `<p class="mq-note">레벨·직업이 맞는 캐릭터가 없어요.</p>`
      : `<div class="mq-chars-head"><b>${allDone ? "모두 깼어요" : `아직 안 깬 캐릭터 <em>${formatCount(todo.length)}</em>명`}</b>${done.length ? `<button type="button" class="mq-done-toggle" data-done-toggle="${sid}" aria-expanded="${open}">${open ? "깬 캐릭터 접기" : `깬 캐릭터 ${formatCount(done.length)}명`}</button>` : ""}</div>
        <div class="mq-chars">${todo.map(c => chip(c, false)).join("")}${open ? done.map(c => chip(c, true)).join("") : ""}</div>`;
    const result = m.remain == null && m.perHour == null && m.remainMinutes == null
      ? `<div class="mq-result is-empty"><span>1회 수익과 걸리는 시간을 적으면<br />남은 수익이 계산돼요</span></div>`
      : `<div class="mq-result">${m.remain != null ? `<small>더 벌 수 있는 메소</small><strong>${escapeHtml(meso(m.remain))}</strong><span>${formatCount(row.left)}명 × ${escapeHtml(meso(row.profit))}</span>` : ""}
          <div class="mq-result-tags">${m.perHour != null ? `<span class="mq-tag is-hour">시간당 ${escapeHtml(meso(m.perHour))}</span>` : ""}${m.remainMinutes != null && row.left ? `<span class="mq-tag is-time">남은 시간 ${escapeHtml(minutesText(m.remainMinutes))}</span>` : ""}</div></div>`;
    return `<article class="mq-card ym-glass${allDone ? " is-clear" : ""}" data-card="${sid}" style="--i:${Math.min(index, 12)}">
      <div class="mq-card-top">
        <span class="mq-npc">${npcFace(q?.start_npc)}</span>
        <div class="mq-title"><a href="/quests/${sid}/">${escapeHtml(name)}</a><small>${q ? `${escapeHtml(levelText(q))}${q.region ? ` · ${escapeHtml(q.region)}` : ""}${q.start_npc?.n ? ` · ${escapeHtml(q.start_npc.n)}` : ""}` : ""}</small></div>
        <button type="button" class="mq-remove" data-remove="${sid}" aria-label="${escapeHtml(name)} 목록에서 빼기" title="목록에서 빼기">×</button>
      </div>
      <div class="mq-money">
        <label class="mq-field"><span>1회 수익</span><span class="mq-input"><input data-profit="${sid}" inputmode="numeric" autocomplete="off" value="${row.profit == null ? "" : escapeHtml(formatCount(row.profit))}" placeholder="예: 50만" /><em>메소</em></span></label>
        <label class="mq-field"><span>걸리는 시간</span><span class="mq-input"><input data-minutes="${sid}" inputmode="decimal" autocomplete="off" value="${row.minutes == null ? "" : escapeHtml(String(row.minutes))}" placeholder="예: 15" /><em>분</em></span></label>
        ${result}
      </div>
      <div class="mq-char-area">${chars}</div>
    </article>`;
  };

  const paint = () => {
    paintRecommendations();
    paintSorts();
    if (!ready) { list.innerHTML = `<p class="empty">돈 되는 퀘스트는 준비 중이에요(sql/116 실행 필요).</p>`; root.querySelector("[data-sum]").innerHTML = ""; return; }
    const rows = saved.map((row, i) => rowOf(row, i));
    paintSum(rows);
    if (!rows.length) {
      list.innerHTML = `<div class="mq-empty ym-glass"><span aria-hidden="true">☆</span><b>아직 고른 퀘스트가 없어요</b><p>위 검색창에서 찾아 넣거나, 퀘스트 정보의 ☆ 버튼을 눌러 넣어 주세요.</p><a class="ym-add" href="/quests/">퀘스트 정보 보러 가기</a></div>`;
      return;
    }
    // 다 깬 퀘스트는 맨 아래로
    const sorted = sortMoney(rows, sort).sort((a, b) => Number(a.q && a.can.length > 0 && !a.left) - Number(b.q && b.can.length > 0 && !b.left));
    list.innerHTML = sorted.map(card).join("");
    mountCatalogImageFallback(list);
    justDone.clear();
  };

  const load = async () => {
    const [store, loaded, recs, admin] = await Promise.all([loadMoneyQuests({ fresh: true }), loadCharacters(), loadRecommendations(), canReviewCatalog()]);
    if (!root.isConnected) return;
    recommendations = recs.rows; recommendationReady = recs.ready; recommendationError = recs.error; reviewer = admin;
    ready = store.ready !== false;
    if (store.error && ready) { list.innerHTML = `<p class="empty">목록을 불러오지 못했어요. ${escapeHtml(translateDbError(store.error))}</p>`; return; }
    saved = store.rows;
    characters = loaded.list ?? [];
    sets = loaded.sets ?? new Map();
    const ids = saved.map(row => row.quest_source_id);
    if (ids.length) {
      const supabase = await getSupabase();
      const result = await supabase.from("catalog_quests").select("source_id, name, min_level, max_level, jobs, region, region_group, start_npc, reward_meso").in("source_id", ids);
      if (!root.isConnected) return;
      quests = new Map((result.data ?? []).map(q => [Number(q.source_id), q]));
    }
    paint();
  };

  // 검색해서 넣기
  const find = root.querySelector("[data-find]"), found = root.querySelector("[data-found]");
  let findId = 0, findTimer = 0, foundRows = [];
  const closeFound = () => { found.hidden = true; found.innerHTML = ""; };
  const paintFound = () => {
    const have = new Set(saved.map(row => row.quest_source_id));
    found.hidden = false;
    found.innerHTML = foundRows.length ? foundRows.slice(0, 8).map(q => {
      const sid = Number(q.source_id), added = have.has(sid);
      return `<button type="button" class="mq-found-row${added ? " is-added" : ""}" data-add="${sid}"${added ? ` aria-disabled="true"` : ""}><span class="mq-npc is-small">${npcFace(q.start_npc)}</span><span class="mq-found-text"><b>${escapeHtml(q.name)}</b><small>${escapeHtml(levelText(q))}${q.region ? ` · ${escapeHtml(q.region)}` : ""}</small></span><span class="mq-found-add">${added ? "넣었어요" : "+ 넣기"}</span></button>`;
    }).join("") : `<p class="mq-found-none">찾는 퀘스트가 없어요.</p>`;
    mountCatalogImageFallback(found);
  };
  find.addEventListener("input", () => {
    clearTimeout(findTimer);
    const text = find.value.trim();
    if (!text) { closeFound(); return; }
    findTimer = setTimeout(async () => {
      const id = ++findId;
      const result = await catalogRpc("catalog_search_quests", { p_query: text, p_region: "", p_level: null, p_page: 0 });
      if (id !== findId || !root.isConnected || find.value.trim() !== text) return;
      foundRows = result.data?.rows ?? [];
      paintFound();
    }, 220);
  });
  find.addEventListener("keydown", event => { if (event.key === "Escape") { find.value = ""; closeFound(); } });
  document.addEventListener("click", function outside(event) {
    if (!root.isConnected) { document.removeEventListener("click", outside); return; }
    if (!event.target.closest(".mq-find")) closeFound();
  });

  const addQuest = async (sid, button) => {
    if (saved.some(row => row.quest_source_id === sid) || adding.has(sid)) return;
    adding.add(sid); if (button) button.disabled = true;
    const q = foundRows.find(r => Number(r.source_id) === sid) || recommendations.find(r => Number(r.quest_source_id) === sid);
    const result = await addMoneyQuest(sid);
    adding.delete(sid); if (button?.isConnected) button.disabled = false;
    if (result.error) { notify(`넣지 못했어요. ${translateDbError(result.error)}`, "error"); return; }
    sfx("check");
    if (button) burstAt(button, undefined, 14, 0.7);
    const store = await loadMoneyQuests();
    saved = store.rows;
    if (q) quests.set(sid, { ...q, jobs: q.jobs ?? [] });
    if (!q?.jobs) {
      const supabase = await getSupabase();
      const one = await supabase.from("catalog_quests").select("source_id, name, min_level, max_level, jobs, region, region_group, start_npc, reward_meso").eq("source_id", sid).maybeSingle();
      if (one.data) quests.set(sid, one.data);
    }
    if (!root.isConnected) return;
    notify(`${q?.name ?? "퀘스트"}을(를) 넣었어요. 1회 수익과 걸리는 시간을 적어 주세요.`, "success");
    paint();
    if (!found.hidden) paintFound();
    root.querySelector(`[data-profit="${sid}"]`)?.focus({ preventScroll: false });
  };

  // 입력칸: 칸을 떠나거나 Enter 면 저장한다. 잘못 적으면 빨갛게 하고 안내.
  const saveField = async input => {
    const sid = Number(input.dataset.profit ?? input.dataset.minutes), isProfit = "profit" in input.dataset;
    const row = saved.find(r => r.quest_source_id === sid);
    if (!row) return;
    const read = isProfit ? readProfit(input.value) : readMinutes(input.value);
    if (read.error) { input.setAttribute("aria-invalid", "true"); notify(read.error, "error"); return; }
    input.removeAttribute("aria-invalid");
    const key = isProfit ? "profit" : "minutes";
    if (row[key] === read.value) return;
    const before = row[key];
    row[key] = read.value;
    const result = await updateMoneyQuest(sid, { [key]: read.value });
    if (result.error) { row[key] = before; notify(`저장하지 못했어요. ${translateDbError(result.error)}`, "error"); return; }
    if (!root.isConnected) return;
    const active = document.activeElement?.closest?.("[data-profit],[data-minutes]");
    const focusKey = active ? `[data-${"profit" in active.dataset ? "profit" : "minutes"}="${active.dataset.profit ?? active.dataset.minutes}"]` : null;
    paint();
    if (focusKey) root.querySelector(focusKey)?.focus({ preventScroll: true });
    const fresh = root.querySelector(`[data-card="${sid}"] .mq-result`);
    fresh?.classList.add("is-flash");
  };
  root.addEventListener("change", event => { const input = event.target.closest("[data-profit],[data-minutes]"); if (input) void saveField(input); });
  root.addEventListener("keydown", event => { if (event.key === "Enter") { const input = event.target.closest("[data-profit],[data-minutes]"); if (input) { event.preventDefault(); input.blur(); } } });

  root.addEventListener("click", async event => {
    if (event.target.closest("[data-rec-more]")) { recAll = !recAll; sfx("tick"); paintRecommendations(); root.querySelector("[data-rec-more]")?.focus({ preventScroll: true }); return; }
    const recAdd = event.target.closest("[data-rec-add]");
    if (recAdd) { await addQuest(Number(recAdd.dataset.recAdd), recAdd); return; }
    if (event.target.closest("[data-rec-retry]")) { const r = await loadRecommendations(); if (!root.isConnected) return; recommendations=r.rows; recommendationReady=r.ready; recommendationError=r.error; paintRecommendations(); return; }
    const sortButton = event.target.closest("[data-sort]");
    if (sortButton) { sort = sortButton.dataset.sort; writeStore(SORT_KEY, sort); sfx("tick"); paint(); root.querySelector(`[data-sort="${sort}"]`)?.focus({ preventScroll: true }); return; }
    const add = event.target.closest("[data-add]");
    if (add) { if (add.getAttribute("aria-disabled") !== "true") await addQuest(Number(add.dataset.add), add); return; }
    const toggle = event.target.closest("[data-done-toggle]");
    if (toggle) { const sid = Number(toggle.dataset.doneToggle); if (openDone.has(sid)) openDone.delete(sid); else openDone.add(sid); paint(); root.querySelector(`[data-done-toggle="${sid}"]`)?.focus({ preventScroll: true }); return; }
    const remove = event.target.closest("[data-remove]");
    if (remove) {
      const sid = Number(remove.dataset.remove), row = saved.find(r => r.quest_source_id === sid);
      const name = quests.get(sid)?.name ?? "퀘스트";
      if (!window.confirm(`"${name}"을(를) 돈 되는 퀘스트에서 뺄까요? 적어 둔 수익·시간도 지워져요.`)) return;
      const result = await removeMoneyQuest(sid);
      if (result.error) { notify(`빼지 못했어요. ${translateDbError(result.error)}`, "error"); return; }
      saved = saved.filter(r => r !== row);
      sfx("tick");
      paint();
      return;
    }
    const chip = event.target.closest("[data-char]");
    if (chip) {
      const id = chip.dataset.char, sid = Number(chip.dataset.sid), key = `${id}:${sid}`;
      if (busy.has(key)) return;
      const set = sets.get(id) ?? sets.set(id, new Set()).get(id), next = !set.has(sid);
      if (next) { set.add(sid); justDone.add(key); openDone.add(sid); } else set.delete(sid);
      busy.add(key);
      const rect = chip.getBoundingClientRect();
      if (next) { sfx("check"); burstAt({ clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }, undefined, 18, 0.8); } else sfx("tick");
      paint();
      root.querySelector(`[data-char="${CSS.escape(id)}"][data-sid="${sid}"]`)?.focus({ preventScroll: true });
      const supabase = await getSupabase();
      const result = next
        ? await supabase.from("character_catalog_quests").insert({ character_id: id, quest_source_id: sid })
        : await supabase.from("character_catalog_quests").delete().eq("character_id", id).eq("quest_source_id", sid);
      busy.delete(key);
      if (!root.isConnected) return;
      if (result.error && !(next && result.error.code === "23505")) { if (next) set.delete(sid); else set.add(sid); notify(`체크를 저장하지 못했어요. ${translateDbError(result.error)}`, "error"); }
      paint();
      root.querySelector(`[data-char="${CSS.escape(id)}"][data-sid="${sid}"]`)?.focus({ preventScroll: true });
    }
  });

  paintSorts();
  if (guest) {
    const result = await loadRecommendations();
    if (!root.isConnected) return;
    recommendations=result.rows; recommendationReady=result.ready; recommendationError=result.error;
    paintRecommendations(); root.querySelector('[data-recommend]').inert=false;
    return;
  }
  await load();
}
