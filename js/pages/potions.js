import { escapeHtml, formatCount, readBig } from "../format.js";
import { POTIONS, SHOP_NPCS, npcIcon, potionIcon } from "../potion-data.js";
import { petPlan, rankPotions, PET_MAX, PET_STEP } from "../potion-calc.js";
import { burstAt, sfx } from "../effects.js";
import { getSupabase } from "../supabase-client.js";
import { translateDbError } from "../db-error.js";
import { notify } from "../toast.js";
import { isLoggedIn } from "../session.js";

// 물약 효율 순위(2026-11-28 사용자 요청). 상점 물약을 회복 1에 드는 메소로 줄 세운다
// (2026-11-29 사용자 요청: 1만 회복당 메소보다 1당 비율을 주인공으로, 1만당은 보조로).
// 묘묘 상점을 켜면 묘묘가 더 싼 물약은 묘묘 가격으로 계산하고 (묘묘)를 붙인다.
// 2026-11-29 추가: 최소 회복량 버튼, 거래소 가격(물약마다 직접 적음, 셋 중 가장 싼 값으로 계산·(거래소) 표시),
//   엘릭서 3종(거래소 전용), 펫 물약 세팅(목표 HP·MP → 권장 %와 안전/가성비 물약).
// 상점·묘묘 가격은 고정 자료라 글자로만, 거래소 가격만 고칠 수 있는 칸으로 보인다.
// 거래소 가격은 로그인하면 계정에 기록이 쌓이고(sql/083, 가장 최근 값 사용), 로그인 전이나 083 전에는 이 기기에만 둔다.
// 고른 탭·묘묘·최대치·목표는 이 기기에만 기억한다(편의용).
const STORE_KEY = "maple-note-potions";
const MARKET_KEY = "maple-note-potion-market";
const TABS = [
  { id: "hp", label: "HP", hint: "HP 1 회복에 드는 메소" },
  { id: "mp", label: "MP", hint: "MP 1 회복에 드는 메소" },
  { id: "both", label: "HP·MP 함께", hint: "HP+MP 1 회복에 드는 메소" },
];
const UNIT = 10000;
// 회복량 버튼(2026-11-29 사용자 요청): 너무 적게 회복하는 물약은 의미가 없어 기준 이상만 본다. 0 = 전체.
// HP·MP 함께 탭은 HP 기준을 HP·MP 각각에 쓴다.
const MIN_STEPS = {
  hp: [0, 300, 500, 1000, 2000, 4000, 5000],
  mp: [0, 300, 1000, 2000, 4000, 5000, 8000],
};
const DEFAULT_MIN = 300;
const stepsOf = (tab) => (tab === "mp" ? MIN_STEPS.mp : MIN_STEPS.hp);
const stepLabel = (value) => (value === 0 ? "전체보기" : value >= 10000 ? `${value / 10000}만` : value >= 1000 ? `${(value / 1000).toLocaleString("ko-KR")}천` : String(value));
// 목표 HP 빠른 입력: 파풀라투스 피해가 4천 미만, 분리 뒤 5천 미만(사용자 값)
const TARGET_PRESETS = { hp: [{ value: 4000, label: "파풀라투스", sub: "4,000" }, { value: 5000, label: "분리 후", sub: "5,000" }], mp: [] };
const SOURCE_NAME = { shop: "상점", myo: "묘묘", market: "거래소" };

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || "{}") || {};
  } catch {
    return {};
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 저장이 막혀도 화면은 그대로 쓴다
  }
}

const readMax = (value) => {
  const number = Number(String(value ?? "").replace(/[,\s]/g, ""));
  return Number.isInteger(number) && number > 0 && number <= 99999 ? number : null;
};

function formatWhen(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
}

function recoverText(row, tab) {
  const parts = [];
  if (tab !== "mp" && row.hp) parts.push(`<span class="pt-hp">HP ${formatCount(row.hp)}</span>`);
  if (tab !== "hp" && row.mp) parts.push(`<span class="pt-mp">MP ${formatCount(row.mp)}</span>`);
  // HP 탭에서 MP도 채워 주면 알려 준다(가격은 HP만으로 나눔)
  if (tab === "hp" && (row.potion.mp || row.potion.mpPct)) parts.push('<span class="pt-also">MP도 회복</span>');
  if (tab === "mp" && (row.potion.hp || row.potion.hpPct)) parts.push('<span class="pt-also">HP도 회복</span>');
  return parts.join("");
}

function badges(potion) {
  const list = [];
  if (potion.malaysia) list.push('<span class="pt-badge is-new">말레이시아</span>');
  if (potion.market) list.push('<span class="pt-badge is-market">거래소 전용</span>');
  if (potion.hpPct || potion.mpPct) {
    const same = potion.hpPct === potion.mpPct;
    list.push(`<span class="pt-badge is-pct">${escapeHtml(same ? `HP·MP ${potion.hpPct}%` : [potion.hpPct && `HP ${potion.hpPct}%`, potion.mpPct && `MP ${potion.mpPct}%`].filter(Boolean).join(" · "))}</span>`);
  }
  if (potion.extra) list.push(`<span class="pt-badge is-extra">${escapeHtml(potion.extra)}</span>`);
  if (potion.unsure) list.push('<span class="pt-badge is-unsure" title="회복량을 해외판 게임 자료로 넣었어요. 메이플랜드 값은 확인이 필요해요.">회복량 확인 필요</span>');
  return list.join("");
}

const sourceMark = (source) => (source === "myo" ? '<em class="pt-myo-mark">(묘묘)</em>' : source === "market" ? '<em class="pt-market-mark">(거래소)</em>' : "");
const nameWithMark = (row) => `${escapeHtml(row.potion.name)}${sourceMark(row.source)}`;
// 1당 메소: 1 근처에서 순위가 갈리므로 소수 셋째 자리까지(1.006 · 1.009 · 1.010)
const perOne = (row) => row.perUnit.toLocaleString("ko-KR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const costText = (row) => formatCount(Math.round(row.perUnit * UNIT));
// 상점 NPC 얼굴 동그라미: 그림에서 얼굴 부분만 보이게 잘라 담는다(그림을 못 받으면 이름 첫 글자)
const MYO_SHOP = { npc: "묘묘", map: "루디브리엄 고양이 상점" };
function npcFace(name, where = "", extra = "") {
  const npc = SHOP_NPCS[name];
  const label = escapeHtml(where ? `${name} · ${where}` : name);
  const first = escapeHtml([...name][0] ?? "?");
  if (!npc) return `<span class="pt-npc is-text${extra}" title="${label}" aria-hidden="true"><b>${first}</b></span>`;
  const style = `--fw:${(npc.w / npc.s).toFixed(3)};--fx:${((npc.cx - npc.s / 2) / npc.s).toFixed(3)};--fy:${((npc.cy - npc.s / 2) / npc.s).toFixed(3)}`;
  return `<span class="pt-npc${extra}" style="${style}" title="${label}" aria-hidden="true" data-first="${first}"><img src="${escapeHtml(npcIcon(npc))}" alt="" loading="lazy" decoding="async" data-npc-img /></span>`;
}
// 실제로 쓴 가격의 NPC(거래소면 없음)
const usedNpc = (potion, source) => (source === "shop" ? npcFace(potion.npc, potion.map, " is-badge") : source === "myo" ? npcFace(MYO_SHOP.npc, MYO_SHOP.map, " is-badge") : "");
const icon = (potion, size) => `<img class="pt-icon" src="${escapeHtml(potionIcon(potion))}" alt="" width="${size}" height="${size}" loading="lazy" />`;

function podium(rows, tab) {
  const top = rows.slice(0, 3);
  if (!top.length) return "";
  return `<ol class="pt-podium" aria-label="효율 상위 3개">${top.map((row, index) => `
    <li class="pt-top is-rank-${row.rank}" style="--i:${index}">
      <span class="pt-top-rank">${row.rank}<small>위</small></span>
      <span class="pt-top-art">${icon(row.potion, 44)}${usedNpc(row.potion, row.source)}</span>
      <strong class="pt-top-name">${nameWithMark(row)}</strong>
      <span class="pt-top-recover">${recoverText(row, tab)}</span>
      <span class="pt-top-cost"><b>${perOne(row)}</b><small>메소 / 회복 1</small></span>
      <span class="pt-top-price"><span>1만 회복 ${costText(row)}</span><span>개당 ${formatCount(row.price)}</span></span>
    </li>`).join("")}</ol>`;
}

export function render(root) {
  const stored = readJson(STORE_KEY);
  const state = {
    tab: TABS.some((tab) => tab.id === stored.tab) ? stored.tab : "hp",
    // 2026-11-29 사용자 요청: 묘묘 상점은 기본 켜짐, 최소 회복량은 기본 300 이상.
    // 예전 저장값(v 없음)은 고르지 않아도 꺼짐·전체가 저장됐으므로 무시하고, 새로 고른 값만 기억한다.
    useMyo: stored.v === 2 ? stored.useMyo !== false : true,
    maxHp: readMax(stored.maxHp),
    maxMp: readMax(stored.maxMp),
    min: Object.fromEntries(TABS.map((tab) => [tab.id, stored.v === 2 && stepsOf(tab.id).includes(stored.min?.[tab.id]) ? stored.min[tab.id] : DEFAULT_MIN])),
    planKind: stored.planKind === "mp" ? "mp" : "hp",
    target: { hp: readMax(stored.target?.hp) ?? 4000, mp: readMax(stored.target?.mp) },
    // 아슬한 세팅 답: { hp: { safe: { key, answer }, value: … }, mp: … }
    risk: { hp: { ...(stored.risk?.hp ?? {}) }, mp: { ...(stored.risk?.mp ?? {}) } },
  };
  // 거래소 가격: { 물약 id: 가격 }. DB 기록(history)이 있으면 그 최신값, 아니면 이 기기 값.
  let markets = {};
  let history = [];
  let useLocal = true;
  let marketNote = "";
  let loadId = 0;
  let saving = false;
  const potionById = new Map(POTIONS.map((potion) => [potion.id, potion]));

  root.innerHTML = `
    <div class="pt-page">
      <header class="pt-head">
        <span class="pt-head-art" aria-hidden="true">${icon({ id: 2000000 }, 48)}${icon({ id: 2000003 }, 48)}</span>
        <div class="pt-head-copy">
          <p class="pt-kicker">물약 효율</p>
          <h1>물약 가성비 순위</h1>
          <p>물약을 <b>회복 1에 드는 메소</b>로 줄 세웠어요. 숫자가 작을수록 싸게 채워요. 거래소 가격을 적으면 상점·묘묘와 비교해 더 싼 값으로 계산해요.</p>
        </div>
      </header>

      <section class="pt-plan ym-glass" aria-labelledby="pt-plan-title" data-plan-kind="${state.planKind}">
        <div class="pt-plan-head">
          <span class="pt-plan-art" aria-hidden="true">${icon({ id: 2001001 }, 40)}</span>
          <div class="pt-plan-copy">
            <h2 id="pt-plan-title">펫 물약 세팅</h2>
            <p>남겨야 할 HP를 적으면 펫 물약 %와 먹일 물약을 골라 줘요.</p>
          </div>
          <div class="pt-plan-kind" role="tablist" aria-label="세팅 종류">
            <button type="button" role="tab" class="is-hp" data-plan-kind="hp" aria-selected="${state.planKind === "hp"}">HP</button>
            <button type="button" role="tab" class="is-mp" data-plan-kind="mp" aria-selected="${state.planKind === "mp"}">MP</button>
          </div>
        </div>
        <div class="pt-plan-inputs">
          <label class="pt-max-field is-hp"><span>내 최대 HP</span><input data-max="hp" inputmode="numeric" autocomplete="off" placeholder="예: 10000" value="${state.maxHp ?? ""}" /></label>
          <label class="pt-max-field is-mp"><span>내 최대 MP</span><input data-max="mp" inputmode="numeric" autocomplete="off" placeholder="예: 12000" value="${state.maxMp ?? ""}" /></label>
          <label class="pt-max-field is-target"><span data-target-label>목표 HP</span><input data-target inputmode="numeric" autocomplete="off" placeholder="예: 4000" /></label>
          <div class="pt-presets" data-presets></div>
        </div>
        <div class="pt-plan-result" data-plan aria-live="polite"></div>
      </section>

      <section class="pt-controls ym-glass" aria-label="순위 보기 설정">
        <div class="pt-tabs" role="tablist" aria-label="회복 종류">
          ${TABS.map((tab) => `<button type="button" role="tab" class="pt-tab is-${tab.id}" data-tab="${tab.id}" aria-selected="${tab.id === state.tab}"><span>${tab.label}</span><small data-tab-count="${tab.id}"></small></button>`).join("")}
        </div>
        <button type="button" class="pt-myo" data-myo role="switch" aria-checked="${state.useMyo}">
          <span class="pt-switch" aria-hidden="true"><i></i></span>
          <span class="pt-myo-copy"><b>묘묘 상점 있음</b><small>더 싼 물약은 묘묘 가격으로</small></span>
        </button>
        <div class="pt-min" role="radiogroup" aria-labelledby="pt-min-title">
          <span class="pt-min-title" id="pt-min-title">최소 회복량 <small data-min-sub></small></span>
          <div class="pt-min-chips" data-min-chips></div>
        </div>
      </section>

      <p class="pt-legend" data-legend></p>
      <div data-podium></div>
      <ol class="pt-list" data-list aria-label="물약 순위"></ol>
      <p class="pt-note" data-hidden-note hidden></p>
      <section class="pt-market-box" data-market-box hidden>
        <h2>거래소 가격을 적으면 순위에 들어가요</h2>
        <div class="pt-market-grid" data-market-grid></div>
      </section>
      <p class="pt-foot">상점·묘묘 가격은 고정 자료라 글자로, <b>거래소 가격</b>은 직접 적는 칸이에요. 셋 중 가장 싼 값으로 계산하고 이름 뒤에 (묘묘)·(거래소)를 붙여요. % 회복 물약은 최대치의 %와 고정량 중 작은 값으로 계산해요. 펫 세팅의 가성비는 같은 물약 2개까지만 봐요(3개부터는 다음 피격 전에 다 먹기 빠듯해요). 능력치만 올려 주는 음식(나시 르막·로티 프라타·꾸이 등)은 빠져 있어요.</p>

      <dialog class="belt-history-dialog" data-market-dialog>
        <div class="belt-history-head">
          <h2 data-market-dialog-title>거래소 가격 기록</h2>
          <button class="text-button" type="button" data-market-dialog-close aria-label="닫기">닫기</button>
        </div>
        <div data-market-dialog-body></div>
        <p class="hint">새 가격은 순위 줄의 거래소 칸에 적고 Enter를 누르거나 칸을 벗어나면 쌓여요.</p>
      </dialog>
    </div>`;

  const list = root.querySelector("[data-list]");
  const dialog = root.querySelector("[data-market-dialog]");
  const max = () => ({ hp: state.maxHp, mp: state.maxMp });
  const historyOf = (id) => history.filter((row) => Number(row.item_id) === id);

  // 거래소 칸: 글자처럼 보이다가 누르면 입력칸이 된다(고칠 수 있는 값은 이것뿐)
  function marketField(potion, used) {
    const value = markets[potion.id];
    const count = useLocal ? 0 : historyOf(potion.id).length;
    return `<label class="pt-src is-market${used ? " is-used" : ""}${value ? "" : " is-empty"}">
      <i>거래소</i>
      <span class="pt-market-input"><input data-market="${potion.id}" inputmode="numeric" autocomplete="off" value="${value ? formatCount(value) : ""}" placeholder="가격 적기" aria-label="${escapeHtml(potion.name)} 거래소 가격(개당 메소)" /><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11.3 2.3a1.4 1.4 0 0 1 2 2L6 11.6 3 12.5l.9-3z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg></span>
      ${count ? `<button type="button" class="pt-market-log" data-market-log="${potion.id}" aria-label="${escapeHtml(potion.name)} 거래소 가격 기록 ${count}개">기록 ${count}</button>` : ""}
    </label>`;
  }

  function sourcesHtml(potion, source) {
    const parts = [];
    if (potion.price) parts.push(`<span class="pt-src is-shop${source === "shop" ? " is-used" : ""}" title="${escapeHtml(potion.npc)} · ${escapeHtml(potion.map)}">${npcFace(potion.npc)}<i>상점</i><b>${formatCount(potion.price)}</b><small>${escapeHtml(potion.npc)} · ${escapeHtml(potion.map)}</small></span>`);
    if (state.useMyo && potion.myo != null) parts.push(`<span class="pt-src is-myo${source === "myo" ? " is-used" : ""}" title="${MYO_SHOP.npc} · ${MYO_SHOP.map}">${npcFace(MYO_SHOP.npc)}<i>묘묘</i><b>${formatCount(potion.myo)}</b>${potion.myo === potion.price ? "<small>상점과 같음</small>" : ""}</span>`);
    parts.push(marketField(potion, source === "market"));
    return parts.join("");
  }

  function rowHtml(row, tab, index) {
    const { potion } = row;
    return `
    <li class="pt-row${row.rank <= 3 ? " is-top" : ""}${potion.malaysia ? " is-malaysia" : ""}" style="--i:${Math.min(index, 20)}; --ratio:${(row.ratio * 100).toFixed(1)}%">
      <span class="pt-rank" aria-label="${row.rank}위">${row.rank}</span>
      <span class="pt-art">${icon(potion, 36)}</span>
      <span class="pt-main">
        <span class="pt-name">${nameWithMark(row)}</span>
        <span class="pt-badges">${badges(potion)}</span>
        <span class="pt-recover">${recoverText(row, tab)}</span>
      </span>
      <span class="pt-price is-${row.source}"><b>${formatCount(row.price)}</b><small>${SOURCE_NAME[row.source]} · 개당</small></span>
      <span class="pt-where">${sourcesHtml(potion, row.source)}</span>
      <span class="pt-eff">
        <span class="pt-eff-num"><b>${perOne(row)}</b><small>메소 / 회복 1</small></span>
        <span class="pt-bar" aria-hidden="true"><i></i></span>
        <span class="pt-eff-sub">1만 회복 ${costText(row)}</span>
      </span>
    </li>`;
  }

  // ── 펫 물약 세팅 ──────────────────────────────────────
  // 아슬한 세팅(%를 낮춰야 딱 맞는 더 싼 물약)은 쓸지 사용자에게 묻는다. 답은 그 상황(% + 물약)에만 기억한다.
  const riskKey = (option) => `${option.percent}:${option.potion.id}:${option.count}`;
  function riskAnswer(slot, risky) {
    const saved = state.risk[state.planKind]?.[slot];
    return risky && saved?.key === riskKey(risky) ? saved.answer : null;
  }

  function optionBody(pick, unit, note) {
    return `
      <div class="pt-opt-main">
        <span class="pt-opt-art">${icon(pick.potion, 40)}${usedNpc(pick.potion, pick.source)}${pick.count > 1 ? `<b class="pt-opt-count">×${pick.count}</b>` : ""}</span>
        <span class="pt-opt-name"><strong>${escapeHtml(pick.potion.name)}${sourceMark(pick.source)}</strong><small>${unit} ${formatCount(pick.recover)}${pick.count > 1 ? ` × ${pick.count} = ${formatCount(pick.recover * pick.count)}` : ""} · 개당 ${formatCount(pick.price)}</small></span>
      </div>
      <span class="pt-opt-set${pick.danger ? " is-risky" : ""}"><b>${pick.percent.toLocaleString("ko-KR")}%</b> 세팅 · ${unit} ${formatCount(pick.keep)} 아래면 먹음</span>
      <span class="pt-opt-cost"><b>${formatCount(pick.cost)}</b><small>메소 / 피격 1번</small></span>
      <p class="pt-opt-note">${note}</p>
      ${pick.danger ? `<p class="pt-opt-danger"><b>${unit} ${formatCount(pick.danger[0])}~${formatCount(pick.danger[1])}</b>일 때는 펫이 물약을 안 먹어요. 이때 ${formatCount(pick.danger[1] + 1)} 미만 피해를 맞으면 죽을 수 있어요.</p>` : ""}
      ${pick.potion.unsure ? '<p class="pt-opt-warn">회복량을 해외판 자료로 넣은 물약이에요. 게임에서 회복량을 한 번 확인해 주세요.</p>' : ""}`;
  }

  // 질문: 더 싼 아슬한 물약을 쓸지
  function riskQuestion(slot, { fit, risky }, answer, plan) {
    if (!risky) return "";
    const unit = state.planKind.toUpperCase();
    const name = escapeHtml(risky.potion.name);
    const amount = formatCount(risky.recover * risky.count);
    if (answer) {
      const text = answer === "yes" ? `${risky.percent}% 세팅 · ${name}${risky.count > 1 ? ` ×${risky.count}` : ""} 사용 중이에요. 위험 구간을 조심하세요.` : fit ? `${plan.percent}%에 딱 맞는 다른 물약을 쓰는 중이에요.` : "아슬한 세팅은 쓰지 않기로 했어요.";
      return `<p class="pt-ask-done">${text} <button type="button" class="pt-ask-reset" data-risk="${slot}" data-answer="reset">다시 고르기</button></p>`;
    }
    return `<div class="pt-ask" role="group" aria-label="아슬한 세팅을 쓸지 고르기">
      <p class="pt-ask-lead"><b>더 싼 방법이 있어요</b> · ${name}${risky.count > 1 ? ` ×${risky.count}` : ""} ${formatCount(risky.cost)}메소</p>
      <p class="pt-ask-copy">${plan.percent}%(${unit} ${formatCount(plan.keep)} 아래면 먹음)에선 ${name}${risky.count > 1 ? ` ${risky.count}개` : ""}(${unit} ${amount} 회복)으로는 조금 모자라 <b>한 번 더 먹을 수 있어요</b>(손해). ${risky.percent}%로 낮추면 한 번에 채우지만, <b>${unit} ${formatCount(risky.danger[0])}~${formatCount(risky.danger[1])}</b>일 때는 펫이 물약을 안 먹어서 ${formatCount(risky.danger[1] + 1)} 미만 피해에 죽을 수 있어요.</p>
      <p class="pt-ask-q">이 체력에서도 안 죽을 자신 있나요?</p>
      <div class="pt-ask-buttons">
        <button type="button" class="pt-ask-yes" data-risk="${slot}" data-answer="yes"><b>자신 있어요</b><small>${risky.percent}% + ${name}</small></button>
        <button type="button" class="pt-ask-no" data-risk="${slot}" data-answer="no"><b>다른 물약 쓸래요</b><small>${fit ? `${plan.percent}% + ${escapeHtml(fit.potion.name)}` : "안전하게 두기"}</small></button>
      </div>
    </div>`;
  }

  function optionCard(slot, pair, shown, other, plan, labels) {
    const answer = riskAnswer(slot, pair.risky);
    const question = riskQuestion(slot, pair, answer, plan);
    const unit = state.planKind.toUpperCase();
    if (!shown) {
      return `<article class="pt-opt is-${slot} is-none${question ? " has-ask" : ""}"><span class="pt-opt-tag">${labels.tag}</span><p>${labels.none}</p>${question}</article>`;
    }
    const cheaper = other && shown.cost < other.cost;
    return `<article class="pt-opt is-${slot}${cheaper ? " is-cheaper" : ""}${shown.danger ? " is-risky" : ""}">
      <span class="pt-opt-tag">${labels.tag}${shown.danger ? '<em class="is-risky">아슬</em>' : ""}${cheaper ? "<em>더 쌈</em>" : ""}</span>
      ${optionBody(shown, unit, shown.danger ? labels.riskyNote : labels.note)}
      ${question}
    </article>`;
  }

  function paintPlan() {
    const kind = state.planKind;
    const box = root.querySelector("[data-plan]");
    const section = root.querySelector(".pt-plan");
    section.dataset.planKind = kind;
    root.querySelectorAll("[data-plan-kind]").forEach((button) => button.tagName === "BUTTON" && button.setAttribute("aria-selected", String(button.dataset.planKind === kind)));
    root.querySelector("[data-target-label]").textContent = `목표 ${kind.toUpperCase()}`;
    const targetInput = root.querySelector("[data-target]");
    if (document.activeElement !== targetInput) targetInput.value = state.target[kind] ?? "";
    root.querySelector("[data-presets]").innerHTML = TARGET_PRESETS[kind]
      .map((preset) => `<button type="button" class="pt-preset" data-preset="${preset.value}" aria-pressed="${state.target[kind] === preset.value}"><span>${preset.label}</span><b>${preset.sub}</b></button>`)
      .join("");

    const maxValue = kind === "hp" ? state.maxHp : state.maxMp;
    const target = state.target[kind];
    const name = kind.toUpperCase();
    if (!maxValue || !target) {
      box.innerHTML = `<p class="pt-plan-wait">${!maxValue ? `내 최대 ${name}` : `목표 ${name}`}를 적으면 권장 %와 물약을 보여 줘요.${kind === "hp" ? " 목표 HP는 받는 피해보다 1 큰 값이 아니라, <b>피해가 이 값 미만</b>일 때의 값이에요(예: 파풀라투스 4,000)." : ""}</p>`;
      return;
    }
    const plan = petPlan(POTIONS, { kind, target, max: max(), useMyo: state.useMyo, markets });
    if (plan.percent == null) {
      box.innerHTML = `<p class="pt-plan-wait is-error">목표 ${name}(${formatCount(target)})가 최대 ${name}(${formatCount(maxValue)})의 ${PET_MAX}%보다 커서 펫 세팅으로 지킬 수 없어요.</p>`;
      return;
    }
    // 카드에 보일 물약: "자신 있어요"면 아슬한 물약, 아니면 딱 맞는 물약
    const shownOf = (slot) => (riskAnswer(slot, plan[slot].risky) === "yes" ? plan[slot].risky : plan[slot].fit);
    const safe = shownOf("safe");
    const value = shownOf("value");
    // 게이지에 아슬한 세팅의 위험 구간 표시(카드에 보이는 것 우선, 없으면 질문 중인 것)
    const lows = [safe, value, plan.safe.risky, plan.value.risky].filter((option) => option?.danger);
    const low = lows[0] ?? null;
    const exact = (target / maxValue) * 100;
    const safeCheaper = safe && value && safe.cost <= value.cost;
    box.innerHTML = `
      <div class="pt-gauge">
        <span class="pt-gauge-label">권장 세팅</span>
        <strong class="pt-gauge-value">${name} <b>${plan.percent.toLocaleString("ko-KR")}%</b></strong>
        <span class="pt-gauge-bar" style="--p:${plan.percent}%${low ? `; --low:${low.percent}%` : ""}" aria-hidden="true"><i></i>${low ? "<s></s>" : ""}<em></em></span>
        <span class="pt-gauge-copy">${formatCount(target)} ÷ ${formatCount(maxValue)} = ${exact.toLocaleString("ko-KR", { maximumFractionDigits: 2 })}% → ${PET_STEP}% 단위로 올려 <b>${plan.percent}%</b> (${name} ${formatCount(plan.keep)} 아래면 먹음)</span>
        <span class="pt-gauge-need">${name}가 1까지 떨어져도 먹은 뒤 <b>${formatCount(plan.keep)}</b> 이상이 돼야 펫이 또 먹지 않아요. 한 개로 <b>${formatCount(plan.keep - 1)}</b> 이상 채우면 안전 세팅이에요.</span>
        ${low ? `<span class="pt-gauge-low"><i aria-hidden="true"></i>${low.percent}%로 낮추면 ${name} ${formatCount(low.danger[0])}~${formatCount(low.danger[1])}에서 펫이 안 먹어요</span>` : ""}
      </div>
      <div class="pt-opts">
        ${optionCard("safe", plan.safe, safe, value, plan, { tag: "안전 세팅", note: "한 번 먹으면 바로 채워져요. 스킬이 끊겨도 안 죽어요.", riskyNote: "한 번 먹으면 바로 채워져요.", none: `${plan.percent}%에서 한 개로 ${formatCount(plan.keep - 1)} 이상 채우는 물약이 없어요. 거래소 가격을 적어 보세요.` })}
        ${optionCard("value", plan.value, value, safe, plan, { tag: "가성비 세팅", note: "피격 뒤 하나, 스킬을 쓸 때 하나 더 먹어야 채워져요. 스킬이 끊기면 위험해요.", riskyNote: "피격 뒤 하나, 스킬을 쓸 때 하나 더 먹어야 채워져요. 스킬이 끊기면 위험해요.", none: `${plan.percent}%에 두 개로 딱 맞는 물약이 없어요.` })}
      </div>
      ${safeCheaper ? '<p class="pt-plan-tip">지금 가격으로는 <b>안전 세팅이 더 싸거나 같아요.</b> 안전 세팅을 추천해요.</p>' : ""}`;
  }

  // ── 순위·거래소 칸 ──────────────────────────────────────
  function paint({ animate = false } = {}) {
    const m = max();
    for (const tab of TABS) {
      const count = rankPotions(POTIONS, { tab: tab.id, useMyo: state.useMyo, max: m, markets }).rows.length;
      root.querySelector(`[data-tab-count="${tab.id}"]`).textContent = `${count}개`;
    }
    root.querySelectorAll("[data-tab]").forEach((button) => button.setAttribute("aria-selected", String(button.dataset.tab === state.tab)));
    root.querySelector("[data-myo]").setAttribute("aria-checked", String(state.useMyo));

    // 회복량 버튼: 버튼마다 해당 개수, 0개면 누를 수 없게
    const steps = stepsOf(state.tab);
    const minNow = state.min[state.tab];
    root.querySelector("[data-min-sub]").textContent = state.tab === "both" ? "한 개에 HP·MP를 각각 이만큼 이상 채우는 것만" : `한 개에 ${state.tab.toUpperCase()}를 이만큼 이상 채우는 것만`;
    root.querySelector("[data-min-chips]").innerHTML = steps
      .map((value, index) => {
        const count = rankPotions(POTIONS, { tab: state.tab, useMyo: state.useMyo, max: m, minRecover: value, markets }).rows.length;
        const on = value === minNow;
        const plus = value && index === steps.length - 1 ? "+" : "";
        return `<button type="button" role="radio" class="pt-min-chip" data-min="${value}" aria-checked="${on}" tabindex="${on ? 0 : -1}"${count || on ? "" : " disabled"} style="--i:${index}" aria-label="${value ? `${formatCount(value)} 이상` : "전체보기"} ${count}개"><b>${stepLabel(value)}${plus}</b><em>${count}</em></button>`;
      })
      .join("");

    const { rows, hidden } = rankPotions(POTIONS, { tab: state.tab, useMyo: state.useMyo, max: m, minRecover: minNow, markets });
    const tab = TABS.find((item) => item.id === state.tab);
    const marks = [state.useMyo && '<em class="pt-myo-mark">(묘묘)</em>', Object.keys(markets).length && '<em class="pt-market-mark">(거래소)</em>'].filter(Boolean);
    root.querySelector("[data-legend]").innerHTML = `<b>${escapeHtml(tab.hint)}</b> · 막대가 길수록 효율이 좋아요${marks.length ? ` · ${marks.join("·")} = 그곳이 더 쌈` : ""}`;
    root.querySelector("[data-podium]").innerHTML = podium(rows, state.tab);
    list.innerHTML = rows.length ? rows.map((row, index) => rowHtml(row, state.tab, index)).join("") : `<li class="pt-empty">${minNow ? `한 개에 ${formatCount(minNow)} 이상 회복하는 물약이 없어요.` : "보여 줄 물약이 없어요."}</li>`;
    list.classList.toggle("is-animate", animate);
    const note = root.querySelector("[data-hidden-note]");
    note.hidden = !hidden;
    if (hidden) note.innerHTML = `% 회복 물약 <b>${hidden}개</b>(혼스터·마나불·엘릭서 등)는 위 펫 세팅 칸에 최대 ${state.tab === "both" ? "HP·MP" : state.tab.toUpperCase()}를 적으면 순위에 들어가요.`;

    // 가격이 없는 거래소 전용 물약(이 탭에서 회복하는 것): 가격을 적는 카드
    const waiting = POTIONS.filter((potion) => potion.market && !markets[potion.id] && (state.tab === "both" ? (potion.hpPct || potion.hp) && (potion.mpPct || potion.mp) : potion[state.tab] || potion[`${state.tab}Pct`]));
    const box = root.querySelector("[data-market-box]");
    box.hidden = !waiting.length;
    root.querySelector("[data-market-grid]").innerHTML = waiting
      .map((potion) => `<div class="pt-market-card"><span class="pt-art">${icon(potion, 36)}</span><span class="pt-main"><span class="pt-name">${escapeHtml(potion.name)}</span><span class="pt-badges">${badges(potion)}</span></span><span class="pt-where">${marketField(potion, false)}</span></div>`)
      .join("") + (marketNote ? `<p class="pt-market-note">${escapeHtml(marketNote)}</p>` : "");

    paintPlan();
    writeJson(STORE_KEY, { v: 2, tab: state.tab, useMyo: state.useMyo, maxHp: state.maxHp, maxMp: state.maxMp, min: state.min, planKind: state.planKind, target: state.target, risk: state.risk });
  }

  // ── 거래소 가격 읽기·쓰기 ─────────────────────────────────
  function latestFromHistory() {
    const out = {};
    for (const row of history) if (out[row.item_id] == null) out[row.item_id] = Number(row.price);
    return out;
  }

  async function loadMarkets() {
    const current = ++loadId;
    if (!isLoggedIn()) {
      useLocal = true;
      history = [];
      markets = readJson(MARKET_KEY);
      marketNote = "로그인하면 거래소 가격이 계정에 기록돼요. 지금은 이 기기에만 저장돼요.";
      return;
    }
    const supabase = await getSupabase();
    const { data, error } = await supabase.from("potion_market_prices").select("id, item_id, price, created_at").order("created_at", { ascending: false });
    if (current !== loadId || !root.isConnected) return;
    if (error) {
      // 표가 아직 없으면(sql/083 실행 전) 이 기기에만 둔다
      useLocal = true;
      history = [];
      markets = readJson(MARKET_KEY);
      marketNote = /potion_market_prices|42P01|PGRST205/.test(`${error.message} ${error.code}`) ? "거래소 가격 기록은 준비 중이라 이 기기에만 저장돼요." : translateDbError(error);
      return;
    }
    useLocal = false;
    marketNote = "";
    history = data ?? [];
    markets = latestFromHistory();
  }

  async function commitMarket(input) {
    const id = Number(input.dataset.market);
    const potion = potionById.get(id);
    if (!potion || saving) return;
    const text = input.value.trim();
    const before = markets[id] ?? null;
    if (!text) {
      if (before == null) return;
      if (useLocal) {
        delete markets[id];
        writeJson(MARKET_KEY, markets);
      } else {
        const count = historyOf(id).length;
        if (!window.confirm(`${potion.name} 거래소 가격 기록 ${count}개를 모두 지울까요?\n지우면 상점·묘묘 가격으로 계산해요.`)) {
          input.value = formatCount(before);
          return;
        }
        saving = true;
        try {
          const supabase = await getSupabase();
          const { error } = await supabase.from("potion_market_prices").delete().eq("item_id", id);
          if (error) {
            notify(translateDbError(error), "error");
            input.value = formatCount(before);
            return;
          }
          await loadMarkets();
        } finally {
          saving = false;
        }
      }
      sfx("uncheck");
      notify(`${potion.name} 거래소 가격을 지웠어요.`);
      paint();
      return;
    }
    const parsed = readBig(text, `${potion.name} 거래소 가격`, 1n);
    if (parsed.error || parsed.value > 10000000000n) {
      notify(parsed.error || "거래소 가격 숫자가 너무 커요.", "error");
      input.classList.add("is-invalid");
      input.focus();
      return;
    }
    input.classList.remove("is-invalid");
    const price = Number(parsed.value);
    if (price === before) {
      input.value = formatCount(price);
      return;
    }
    if (useLocal) {
      markets[id] = price;
      writeJson(MARKET_KEY, markets);
    } else {
      saving = true;
      try {
        const supabase = await getSupabase();
        const { error } = await supabase.from("potion_market_prices").insert({ item_id: id, price: String(price) });
        if (!root.isConnected) return;
        if (error) {
          notify(translateDbError(error), "error");
          return;
        }
        await loadMarkets();
      } finally {
        saving = false;
      }
    }
    sfx("check");
    const wasRank = before == null;
    notify(`${potion.name} 거래소 가격 ${formatCount(price)}메소${useLocal ? "" : "를 기록했어요"}${useLocal ? "로 계산해요" : ""}.`);
    paint();
    // 새로 순위에 들어간 줄을 반짝 보여 준다
    const field = root.querySelector(`.pt-list [data-market="${id}"]`);
    if (field) {
      const row = field.closest(".pt-row");
      row.classList.add("is-flash");
      if (wasRank) row.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      burstAt(field, ["#7ee0d0", "#ffe28a", "#ffffff"], 14, 0.6);
    }
  }

  function paintHistory(id) {
    const potion = potionById.get(id);
    const rows = historyOf(id);
    dialog.dataset.item = String(id);
    root.querySelector("[data-market-dialog-title]").textContent = `${potion?.name ?? ""} 거래소 가격 기록`;
    root.querySelector("[data-market-dialog-body]").innerHTML = rows.length
      ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>가격</th><th>이전과 차이</th><th>기록 시각</th><th></th></tr></thead><tbody>${rows
          .map((row, index) => {
            const older = rows[index + 1];
            const diff = older ? Number(row.price) - Number(older.price) : null;
            const diffText = diff == null ? "-" : diff === 0 ? "0" : `${diff > 0 ? "+" : ""}${formatCount(diff)}`;
            return `<tr><td class="num">${formatCount(row.price)}</td><td class="num ${diff > 0 ? "is-gain" : diff < 0 ? "is-loss" : ""}">${diffText}</td><td>${escapeHtml(formatWhen(row.created_at))}</td><td><button class="text-button is-danger" type="button" data-market-delete="${escapeHtml(row.id)}">삭제</button></td></tr>`;
          })
          .join("")}</tbody></table></div>`
      : '<p class="hint">기록이 없어요.</p>';
  }

  async function deleteHistory(rowId) {
    const row = history.find((item) => item.id === rowId);
    if (!row || !window.confirm(`${formatCount(row.price)}메소 기록을 삭제할까요?`)) return;
    const supabase = await getSupabase();
    const { error } = await supabase.from("potion_market_prices").delete().eq("id", rowId);
    if (!root.isConnected) return;
    if (error) {
      notify(translateDbError(error), "error");
      return;
    }
    notify("거래소 가격 기록을 삭제했어요.");
    await loadMarkets();
    paint();
    if (dialog.open) paintHistory(Number(row.item_id));
  }

  // ── 이벤트 ────────────────────────────────────────────
  root.addEventListener("click", (event) => {
    const tabButton = event.target.closest("[data-tab]");
    if (tabButton && tabButton.dataset.tab !== state.tab) {
      state.tab = tabButton.dataset.tab;
      sfx("tick");
      paint({ animate: true });
      return;
    }
    const kindButton = event.target.closest("button[data-plan-kind]");
    if (kindButton && kindButton.dataset.planKind !== state.planKind) {
      state.planKind = kindButton.dataset.planKind;
      sfx("tick");
      paintPlan();
      paint();
      return;
    }
    const ask = event.target.closest("[data-risk]");
    if (ask) {
      const slot = ask.dataset.risk;
      const plan = petPlan(POTIONS, { kind: state.planKind, target: state.target[state.planKind], max: max(), useMyo: state.useMyo, markets });
      const risky = plan[slot]?.risky;
      if (ask.dataset.answer === "reset" || !risky) delete state.risk[state.planKind][slot];
      else state.risk[state.planKind][slot] = { key: riskKey(risky), answer: ask.dataset.answer };
      sfx(ask.dataset.answer === "yes" ? "check" : "tick");
      paint();
      // 고른 뒤 같은 카드의 버튼(또는 다시 고르기)에 초점
      root.querySelector(`.pt-opt.is-${slot} [data-risk]`)?.focus();
      return;
    }
    const preset = event.target.closest("[data-preset]");
    if (preset) {
      state.target[state.planKind] = Number(preset.dataset.preset);
      root.querySelector("[data-target]").value = preset.dataset.preset;
      sfx("tick");
      paint();
      return;
    }
    const minButton = event.target.closest("[data-min]");
    if (minButton && !minButton.disabled) {
      const value = Number(minButton.dataset.min);
      if (value !== state.min[state.tab]) {
        state.min[state.tab] = value;
        sfx("tick");
        paint({ animate: true });
        root.querySelector(`[data-min="${value}"]`)?.focus();
      }
      return;
    }
    if (event.target.closest("[data-myo]")) {
      state.useMyo = !state.useMyo;
      sfx(state.useMyo ? "check" : "uncheck");
      paint({ animate: true });
      return;
    }
    const log = event.target.closest("[data-market-log]");
    if (log) {
      event.preventDefault();
      paintHistory(Number(log.dataset.marketLog));
      if (!dialog.open) dialog.showModal();
      return;
    }
    if (event.target.closest("[data-market-dialog-close]")) {
      dialog.close();
      return;
    }
    const del = event.target.closest("[data-market-delete]");
    if (del) deleteHistory(del.dataset.marketDelete);
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });

  root.addEventListener("keydown", (event) => {
    const market = event.target.closest("[data-market]");
    if (market && event.key === "Enter") {
      event.preventDefault();
      market.blur(); // blur 에서 저장
      return;
    }
    if (market && event.key === "Escape") {
      const before = markets[Number(market.dataset.market)];
      market.value = before ? formatCount(before) : "";
      market.blur();
      return;
    }
    // 회복량 버튼: 좌우 화살표로 누를 수 있는 다음 버튼
    const chip = event.target.closest("[data-min]");
    if (chip && ["ArrowLeft", "ArrowRight"].includes(event.key)) {
      const chips = [...root.querySelectorAll("[data-min]:not(:disabled)")];
      const next = chips[(chips.indexOf(chip) + (event.key === "ArrowRight" ? 1 : chips.length - 1)) % chips.length];
      next?.click();
      event.preventDefault();
      return;
    }
    const tabButton = event.target.closest("[data-tab]");
    if (!tabButton || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    const index = TABS.findIndex((tab) => tab.id === tabButton.dataset.tab);
    const next = TABS[(index + (event.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
    state.tab = next.id;
    paint({ animate: true });
    root.querySelector(`[data-tab="${next.id}"]`).focus();
    event.preventDefault();
  });

  // NPC 그림을 못 받으면 첫 글자로(error 는 버블링하지 않아 잡는 단계에서 받는다)
  root.addEventListener("error", (event) => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.matches("[data-npc-img]")) return;
    const face = img.closest(".pt-npc");
    face.classList.add("is-text");
    face.innerHTML = `<b>${escapeHtml(face.dataset.first ?? "?")}</b>`;
  }, true);

  root.addEventListener("focusout", (event) => {
    const market = event.target.closest?.("[data-market]");
    if (!market) return;
    // 다른 거래소 칸으로 바로 옮겨 가면, 다시 그린 뒤에도 그 칸에 커서를 둔다
    const next = event.relatedTarget?.closest?.("[data-market]")?.dataset.market;
    const inList = event.relatedTarget?.closest?.(".pt-list, .pt-market-grid") ? true : false;
    commitMarket(market).then(() => {
      if (!next || !inList || !root.isConnected) return;
      const again = root.querySelector(`[data-market="${next}"]`);
      if (again && document.activeElement !== again) again.focus();
    });
  });

  root.addEventListener("input", (event) => {
    const input = event.target.closest("[data-max], [data-target]");
    if (!input) return;
    const value = readMax(input.value);
    input.classList.toggle("is-invalid", Boolean(input.value.trim()) && value === null);
    if (input.matches("[data-target]")) state.target[state.planKind] = value;
    else if (input.dataset.max === "hp") state.maxHp = value;
    else state.maxMp = value;
    paint();
  });

  // 처음엔 이 기기 값으로 바로 그리고, 로그인했으면 계정 기록을 읽어 다시 그린다
  markets = readJson(MARKET_KEY);
  paint({ animate: true });
  loadMarkets().then(() => {
    if (root.isConnected) paint();
  });
}
