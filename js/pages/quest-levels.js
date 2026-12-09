// 시작 레벨 확인(도감 관리자 전용, 2026-12-07 사용자 요청). 원본 v83에 시작 레벨이 없어 선행 퀘스트로 짐작한 값이
// 지금 값과 다른 퀘스트만 모아, 관리자가 게임에서 확인한 레벨을 바로 적는다. 저장은 퀘스트 수정과 같은 catalog_quest_edit_save
// (운영자 값이라 수집 자료를 다시 등록해도 유지). 짐작 값은 참고만 하고 자동으로 넣지 않는다.
import { canReviewCatalog } from "../catalog-review.js";
import { catalogError } from "../catalog.js";
import { clearCatalogCache } from "../catalog-api.js";
import { escapeHtml, formatCount } from "../format.js";
import { getSupabase } from "../supabase-client.js";
import { notify } from "../toast.js";
import { sfx } from "../effects.js";

// 비공개 수집 도구가 만든 확인 목록(level-questions.json, 2026-12-07). [번호, 선행 퀘스트로 짐작한 레벨]
const CHECKS = [[2178, 25], [2209, 30], [2210, 30], [2211, 30], [3081, 17], [3082, 17], [3527, 103], [3528, 135], [3529, 103],
  [3537, 120], [3539, 103], [3634, 35], [3946, 27], [21015, 5], [21016, 5], [21017, 5], [21018, 5]];

const esc = value => escapeHtml(String(value ?? ""));
const lv = value => value == null ? "없음" : `Lv.${formatCount(value)}`;

function card(item, index) {
  const q = item.quest;
  if (!q) return `<article class="ql-card ym-glass" style="--i:${index}"><div class="ql-copy"><strong>퀘스트 ${esc(item.sid)}</strong><p class="mt-meta">${esc(item.error ?? "퀘스트를 찾지 못했어요(삭제됐을 수 있어요).")}</p></div></article>`;
  const pre = item.prerequisites.map(p => `<a href="/quests/${esc(p.source_id)}/">${esc(p.name)} <small>${esc(lv(p.min_level))}</small></a>`).join("");
  return `<article class="ql-card ym-glass${item.saved ? " is-saved" : ""}" style="--i:${index}" data-ql="${esc(item.sid)}">
    <div class="ql-copy">
      <div class="ql-title"><a href="/quests/${esc(item.sid)}/"><strong>${esc(q.name)}</strong></a><span class="ym-badge">${esc(item.sid)}</span>${item.saved ? `<span class="ql-done">확인함</span>` : ""}</div>
      <p class="mt-meta">${esc(q.region ?? "지역 없음")}${q.start_npc?.n ? ` · ${esc(q.start_npc.n)}` : ""}</p>
      ${pre ? `<p class="ql-pre"><span>선행</span>${pre}</p>` : ""}
    </div>
    <div class="ql-levels"><span><small>지금</small><b>${esc(lv(q.min_level))}</b></span><span><small>선행 기준 짐작</small><b class="ql-guess">${esc(lv(item.guess))}</b></span></div>
    <form class="ql-form" data-ql-form="${esc(item.sid)}"><label><span class="sr-only">${esc(q.name)} 시작 레벨</span><input name="level" type="number" min="1" max="300" step="1" inputmode="numeric" placeholder="확인한 레벨" value="${esc(q.min_level ?? "")}" /></label><button type="submit" class="primary-button">저장</button></form>
  </article>`;
}

export async function render(root) {
  root.innerHTML = `<section class="mt-page"><p class="hint">권한을 확인하는 중입니다.</p></section>`;
  if (!await canReviewCatalog()) {
    if (!root.isConnected) return;
    root.innerHTML = `<section class="mt-page"><header class="ym-page-head"><div><h1>시작 레벨 확인</h1><p>도감 관리자만 볼 수 있어요.</p></div></header><a class="mo-ghost" href="/quests/">퀘스트 정보로</a></section>`;
    return;
  }
  root.innerHTML = `<section class="mt-page">
    <header class="ym-page-head"><div><h1>시작 레벨 확인</h1><p>원본에 시작 레벨이 없어 확인이 필요한 퀘스트예요. 게임에서 확인한 레벨을 적고 저장하면 바로 공개되고, 자료를 다시 등록해도 유지돼요.</p></div>
      <div><span class="ym-badge">관리자 전용</span><a class="mo-ghost" href="/quest-review/">퀘스트 검토함</a><a class="mo-ghost" href="/quests/">퀘스트 정보로</a></div></header>
    <p class="mt-count" data-ql-count></p>
    <div class="ql-list" data-ql-list aria-live="polite"><p class="hint">불러오는 중입니다.</p></div>
  </section>`;
  const supabase = await getSupabase();
  const items = await Promise.all(CHECKS.map(async ([sid, guess]) => {
    const result = await supabase.rpc("catalog_quest_detail", { p_source_id: sid });
    return { sid, guess, quest: result.data?.quest ?? null, prerequisites: result.data?.prerequisites ?? [], error: result.error ? catalogError(result.error) : null, saved: false };
  }));
  if (!root.isConnected) return;
  const paint = () => {
    root.querySelector("[data-ql-count]").textContent = `확인할 퀘스트 ${items.length}개 · 이번에 저장 ${items.filter(x => x.saved).length}개`;
    root.querySelector("[data-ql-list]").innerHTML = items.map(card).join("");
  };
  paint();

  root.addEventListener("submit", async event => {
    const form = event.target.closest("[data-ql-form]");
    if (!form) return;
    event.preventDefault();
    const item = items.find(x => String(x.sid) === form.dataset.qlForm), q = item?.quest;
    if (!q) return;
    const input = form.elements.level, value = Number(input.value);
    if (!input.value.trim() || !Number.isInteger(value) || value < 1 || value > 300) { notify("시작 레벨은 1~300 정수로 적어 주세요.", "error"); input.focus(); return; }
    if (q.max_level != null && value > q.max_level) { notify(`최대 레벨(${q.max_level})보다 클 수 없어요.`, "error"); input.focus(); return; }
    const button = form.querySelector("button");
    button.disabled = true;
    const result = await supabase.rpc("catalog_quest_edit_save", { p_id: q.id, p_version: q.version, p_name: q.name, p_min_level: value, p_max_level: q.max_level ?? null,
      p_reward_exp: q.reward_exp ?? null, p_reward_meso: q.reward_meso ?? null, p_reward_fame: q.reward_fame ?? null });
    if (!root.isConnected) return;
    button.disabled = false;
    if (result.error) {
      notify(result.error.code === "40001" ? "다른 곳에서 먼저 고쳤어요. 새로고침한 뒤 다시 저장해 주세요." : result.error.code === "42501" ? "퀘스트를 고칠 권한이 없습니다." : catalogError(result.error), "error");
      return;
    }
    const fresh = result.data?.quest ?? (await supabase.rpc("catalog_quest_detail", { p_source_id: item.sid })).data?.quest;
    if (fresh) item.quest = fresh;
    item.saved = true;
    clearCatalogCache();
    sfx("check");
    notify(`${q.name} 시작 레벨을 Lv.${value}로 저장했어요.`, "success");
    paint();
    root.querySelector(`[data-ql="${item.sid}"] input`)?.focus();
  });
}
