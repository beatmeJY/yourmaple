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

// 2026-11-29 v2 디자인(사용자 디자인, 기능은 그대로): 히어로 큰 물약·구슬 탭 3개·조건판·펫 세팅 한 줄·상위 5개 보상 카드·6위부터 줄·거래소 카드·물약 자세히 창.
// 디자인의 색 병 그림 대신 실제 아이템 그림을 쓴다(사용자 결정: HP 빨간 포션·MP 파란 포션·함께 수박, 펫 세팅은 허스키).
const HERO = {
  hp: { id: 2000000, kick: "POTION EFFICIENCY · HP", t1: "HP 물약", ribbon: "회복 1에 드는 메소, 작을수록 이득!" },
  mp: { id: 2000003, kick: "POTION EFFICIENCY · MP", t1: "MP 물약", ribbon: "회복 1에 드는 메소, 작을수록 이득!" },
  both: { id: 2001000, kick: "POTION EFFICIENCY · HP+MP", t1: "HP·MP 함께", ribbon: "HP+MP 1 회복에 드는 메소, 작을수록 이득!" },
};
const ORB_GLYPH = { hp: "HP", mp: "MP", both: "H+M" };
const HUSKY = "https://maplestory.io/api/GMS/83/pet/5000006/render/stand0";
const PODIUM = 5;
const LIST_FOLD = 5;
const LOCK_SVG = '<svg class="pt-lock" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M7 11V8a5 5 0 0 1 10 0v3" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/><rect x="4.5" y="11" width="15" height="10" rx="3" fill="#ffd75e" stroke="#8a5a00" stroke-width="1.5"/><circle cx="12" cy="16" r="1.7" fill="#8a5a00"/></svg>';

// 이 탭에서 회복하는 물약인지(거래소 카드용)
const recoversIn = (potion, tab) =>
  tab === "both" ? Boolean((potion.hp || potion.hpPct) && (potion.mp || potion.mpPct)) : Boolean(potion[tab] || potion[`${tab}Pct`]);
// 거래소 카드 설명: 고정량은 숫자, % 물약은 %
const recoverDesc = (potion) =>
  [potion.hp ? `HP ${formatCount(potion.hp)}` : potion.hpPct ? `HP ${potion.hpPct}%` : "", potion.mp ? `MP ${formatCount(potion.mp)}` : potion.mpPct ? `MP ${potion.mpPct}%` : ""].filter(Boolean).join(" · ");
// 실제로 쓴 가격을 파는 곳
const whereOf = (row) => (row.source === "shop" ? `${row.potion.npc} · ${row.potion.map}` : row.source === "myo" ? `${MYO_SHOP.npc} · ${MYO_SHOP.map}` : "거래소");
const srcChip = (source) => `<i class="pt-chip is-${source}">${SOURCE_NAME[source]}</i>`;
// 자세히 창 그림 둘레 반짝이(창은 맨 위 층이라 화면 파티클 대신 CSS로)
const SPARKS = Array.from({ length: 12 }, (_, i) => {
  const angle = (i / 12) * Math.PI * 2;
  const radius = 62 + (i % 3) * 20;
  return `<i style="--dx:${Math.round(Math.cos(angle) * radius)}px;--dy:${Math.round(Math.sin(angle) * radius)}px;--sc:${["#ffe28a", "#ffffff", "#ff9a6b", "#c9a6ff"][i % 4]};animation-delay:${i * 14}ms"></i>`;
}).join("");
const coin = '<i class="pt-coin" aria-hidden="true"></i>';

function loot(row, index, tab, market) {
  const { potion } = row;
  return `
    <article class="pt-loot is-g${index + 1}" style="--i:${index}">
      ${index === 0 ? '<span class="pt-rays" aria-hidden="true"></span>' : ""}
      <span class="pt-rib">${row.rank}위</span>
      <span class="pt-lslot">${icon(potion, 44)}${usedNpc(potion, row.source)}</span>
      <h3><button type="button" class="pt-nmb" data-detail="${potion.id}" aria-label="${escapeHtml(potion.name)}, ${row.rank}위, 회복 1당 ${perOne(row)}메소 · 자세히 보기">${nameWithMark(row)}</button></h3>
      <span class="pt-lsub">${recoverText(row, tab)}</span>
      <span class="pt-lnum"><b>${perOne(row)}</b><small>메소 / 회복 1</small></span>
      <span class="pt-lfoot">${coin}${formatCount(row.price)}${srcChip(row.source)}</span>
      <span class="pt-lw">1만 회복 ${costText(row)}메소 · ${escapeHtml(whereOf(row))}</span>
      ${potion.unsure ? '<span class="pt-badge is-unsure" title="회복량을 해외판 게임 자료로 넣었어요. 메이플랜드 값은 확인이 필요해요.">회복량 확인 필요</span>' : ""}
      ${market}
    </article>`;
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
    // 화면에서만: 6위부터 전부 펼침, 거래소 카드 전부 보기
    listAll: false,
    marketAll: false,
  };
  // 거래소 가격: { 물약 id: 가격 }. DB 기록(history)이 있으면 그 최신값, 아니면 이 기기 값.
  let markets = {};
  let history = [];
  let useLocal = true;
  let marketNote = "";
  let loadId = 0;
  let saving = false;
  let lastRows = [];
  const potionById = new Map(POTIONS.map((potion) => [potion.id, potion]));

  root.innerHTML = `
    <div class="pt-page" data-tone="${state.tab}">
      <header class="pt-hero">
        <div class="pt-hero-copy">
          <p class="pt-kick" data-kick></p>
          <h1><span data-t1></span><span>가성비 순위</span></h1>
          <p class="pt-ribbon" data-ribbon></p>
          <div class="pt-stats" data-stats></div>
        </div>
        <button type="button" class="pt-hpot" data-hpot aria-label="물약 흔들기">
          <span class="pt-hglow" aria-hidden="true"></span><span class="pt-ped" aria-hidden="true"></span>
          <span class="pt-hbot" data-hbot aria-hidden="true"><img data-hero-img src="${escapeHtml(potionIcon({ id: HERO[state.tab].id }))}" alt="" decoding="async" /></span>
          <i class="pt-tw is-1" aria-hidden="true"></i><i class="pt-tw is-2" aria-hidden="true"></i><i class="pt-tw is-3" aria-hidden="true"></i>
        </button>
      </header>

      <section class="pt-tray" role="tablist" aria-label="회복 종류">
        ${TABS.map((tab) => `<button type="button" role="tab" class="pt-orb is-${tab.id}" data-tab="${tab.id}" aria-selected="${tab.id === state.tab}">
          <span class="pt-og" aria-hidden="true"><span class="pt-lq"><i class="pt-w1"></i><i class="pt-w2"></i></span><span class="pt-shn"></span><b class="pt-gl">${ORB_GLYPH[tab.id]}</b></span>
          <span class="pt-ol">${tab.label}</span>
          <em class="pt-oc" data-tab-count="${tab.id}"></em>
        </button>`).join("")}
      </section>

      <section class="pt-panel pt-cond" aria-label="순위 보기 조건">
        <div class="pt-prow">
          <div class="pt-plab" id="pt-min-title"><b>최소 회복량</b><small data-min-sub></small></div>
          <div class="pt-keys" role="radiogroup" aria-labelledby="pt-min-title" data-min-chips></div>
        </div>
        <div class="pt-prow">
          <button type="button" class="pt-lever" data-myo role="switch" aria-checked="${state.useMyo}">
            <span class="pt-trackl" aria-hidden="true"><i class="pt-thumb" data-myo-thumb></i></span>
            <span class="pt-lt"><b>묘묘 상점 켜기</b><small>더 싸면 묘묘 가격으로 계산해요</small></span>
          </button>
          <div class="pt-maxs">
            <label class="pt-gf"><i class="is-hp">최대 HP</i><input data-max="hp" inputmode="numeric" autocomplete="off" placeholder="예: 10000" value="${state.maxHp ?? ""}" aria-label="내 최대 HP" /></label>
            <label class="pt-gf"><i class="is-mp">최대 MP</i><input data-max="mp" inputmode="numeric" autocomplete="off" placeholder="예: 12000" value="${state.maxMp ?? ""}" aria-label="내 최대 MP" /></label>
          </div>
        </div>
      </section>

      <h2 class="pt-sech"><img class="pt-sech-pet" src="${HUSKY}" alt="" width="41" height="37" decoding="async" />펫 물약 세팅 <small>맞아도 안 죽는 가장 싼 세팅</small></h2>
      <section class="pt-pet" aria-label="펫 물약 세팅" data-plan-kind="${state.planKind}">
        <div class="pt-panel pt-pet-cond">
          <div class="pt-prow">
            <div class="pt-plab"><b>세팅 종류</b></div>
            <div class="pt-keys" role="tablist" aria-label="세팅 종류">
              <button type="button" role="tab" class="pt-key is-hp" data-plan-kind="hp" aria-selected="${state.planKind === "hp"}"><span>HP</span></button>
              <button type="button" role="tab" class="pt-key is-mp" data-plan-kind="mp" aria-selected="${state.planKind === "mp"}"><span>MP</span></button>
            </div>
          </div>
          <div class="pt-prow">
            <div class="pt-plab"><b data-pet-max-label>내 최대 HP</b></div>
            <label class="pt-gf"><i data-pet-max-chip class="is-hp">최대 HP</i><input data-max="${state.planKind}" data-pet-max inputmode="numeric" autocomplete="off" placeholder="예: 10000" aria-label="내 최대 HP" /></label>
          </div>
          <div class="pt-prow">
            <div class="pt-plab"><b data-target-label>목표 HP</b></div>
            <label class="pt-gf"><i class="is-target">목표</i><input data-target inputmode="numeric" autocomplete="off" placeholder="예: 4000" aria-label="목표 HP" /></label>
            <div class="pt-keys" data-presets></div>
          </div>
        </div>
        <div class="pt-plan-out" data-plan aria-live="polite"></div>
      </section>

      <h2 class="pt-sech">가성비 순위 <small>이름을 누르면 자세히 볼 수 있어요</small></h2>
      <p class="pt-legend" data-legend></p>
      <section class="pt-pod" data-podium aria-label="효율 상위 5개"></section>
      <div class="pt-rest" data-rest>
        <h2 class="pt-sech">6위부터 <small>회복 1당 메소가 작을수록 위</small></h2>
        <ol class="pt-list" data-list aria-label="6위부터 물약 순위"></ol>
        <button type="button" class="pt-b3 pt-more" data-list-more></button>
      </div>
      <p class="pt-note" data-hidden-note hidden></p>

      <h2 class="pt-sech">거래소 가격 적기 <small>더 싸면 순위에 반영돼요</small></h2>
      <div class="pt-ex" data-market-grid></div>
      <button type="button" class="pt-b3 pt-more" data-market-more></button>
      <p class="pt-note" data-market-note hidden></p>
      <p class="pt-note">상점·묘묘 가격은 고정 자료라 글자로, <b>거래소 가격</b>은 직접 적는 칸이에요(Enter를 누르거나 칸을 벗어나면 저장, Esc는 취소). 셋 중 가장 싼 값으로 계산하고 이름 뒤에 (묘묘)·(거래소)를 붙여요. % 회복 물약은 최대치의 %와 고정량 중 작은 값으로 계산해요. 펫 세팅의 가성비는 같은 물약 2개까지만 봐요(3개부터는 다음 피격 전에 다 먹기 빠듯해요). 능력치만 올려 주는 음식(나시 르막·로티 프라타·꾸이 등)은 빠져 있어요.</p>

      <dialog class="pt-detail" data-detail-dialog aria-labelledby="pt-detail-title"><div class="pt-mdl" data-detail-body></div></dialog>

      <dialog class="belt-history-dialog" data-market-dialog>
        <div class="belt-history-head">
          <h2 data-market-dialog-title>거래소 가격 기록</h2>
          <button class="text-button" type="button" data-market-dialog-close aria-label="닫기">닫기</button>
        </div>
        <div data-market-dialog-body></div>
        <p class="hint">새 가격은 거래소 칸에 적고 Enter를 누르거나 칸을 벗어나면 쌓여요.</p>
      </dialog>
    </div>`;

  const page = root.querySelector(".pt-page");
  const list = root.querySelector("[data-list]");
  const dialog = root.querySelector("[data-market-dialog]");
  const detail = root.querySelector("[data-detail-dialog]");
  const max = () => ({ hp: state.maxHp, mp: state.maxMp });
  const historyOf = (id) => history.filter((row) => Number(row.item_id) === id);

  // 거래소 칸(고칠 수 있는 값은 이것뿐). 로그인 기록이 있으면 "기록 n" 버튼
  function marketField(potion, used, placeholder = "가격") {
    const value = markets[potion.id];
    const count = useLocal ? 0 : historyOf(potion.id).length;
    return `<label class="pt-gf is-market${used ? " is-used" : ""}${value ? "" : " is-empty"}">
      <i class="is-market">거래소</i>
      <input data-market="${potion.id}" inputmode="numeric" autocomplete="off" value="${value ? formatCount(value) : ""}" placeholder="${placeholder}" aria-label="${escapeHtml(potion.name)} 거래소 가격(개당 메소)" />
      ${count ? `<button type="button" class="pt-market-log" data-market-log="${potion.id}" aria-label="${escapeHtml(potion.name)} 거래소 가격 기록 ${count}개">기록 ${count}</button>` : ""}
    </label>`;
  }

  function rowHtml(row, tab, index) {
    const { potion } = row;
    return `
    <li class="pt-shop${potion.malaysia ? " is-malaysia" : ""}" style="--i:${Math.min(index, 20)}; --ratio:${Math.max(6, row.ratio * 100).toFixed(1)}%">
      <span class="pt-rkb" aria-label="${row.rank}위">${row.rank}</span>
      <span class="pt-slot">${icon(potion, 36)}</span>
      <button type="button" class="pt-info" data-detail="${potion.id}" aria-label="${escapeHtml(potion.name)}, ${row.rank}위, 회복 1당 ${perOne(row)}메소 · 자세히 보기">
        <b>${nameWithMark(row)}</b>
        <small>${recoverText(row, tab)}${badges(potion)}</small>
      </button>
      <span class="pt-cost">${usedNpc(potion, row.source)}${coin}<b>${formatCount(row.price)}</b>${srcChip(row.source)}</span>
      <span class="pt-gauge"><span class="pt-seg" aria-hidden="true"><i></i></span><b>${perOne(row)}</b><small>1만 ${costText(row)}</small></span>
      ${marketField(potion, row.source === "market")}
    </li>`;
  }

  // ── 물약 자세히 창 ────────────────────────────────────
  function paintDetail(id) {
    const body = root.querySelector("[data-detail-body]");
    const row = lastRows.find((item) => item.potion.id === id);
    detail.dataset.item = String(id);
    if (!row) {
      body.innerHTML = `<p class="pt-note">지금 조건에서는 순위에 없는 물약이에요.</p><button type="button" class="pt-b3 is-green" data-detail-close>닫기</button>`;
      return;
    }
    const { potion } = row;
    const opts = [
      potion.price && { key: "shop", price: potion.price, who: npcFace(potion.npc, potion.map), where: `${potion.npc} · ${potion.map}` },
      potion.myo != null && { key: "myo", price: potion.myo, who: npcFace(MYO_SHOP.npc, MYO_SHOP.map), where: state.useMyo ? MYO_SHOP.map : "묘묘 상점 꺼짐" },
      markets[id] && { key: "market", price: markets[id], who: "", where: "내가 적은 값" },
    ].filter(Boolean);
    const top = Math.max(...opts.map((opt) => opt.price));
    body.innerHTML = `
      <button type="button" class="pt-b3 pt-mx" data-detail-close aria-label="닫기"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      <div class="pt-mh">
        <div class="pt-mart"><span class="pt-sparks" aria-hidden="true">${SPARKS}</span>${icon(potion, 44)}</div>
        <div>
          <p class="pt-kk">${row.rank}위 · ${escapeHtml(whereOf(row))}</p>
          <h2 id="pt-detail-title">${nameWithMark(row)}</h2>
          <span class="pt-msub">${recoverText(row, state.tab)}</span>
          <span class="pt-badges">${badges(potion)}</span>
        </div>
      </div>
      <div class="pt-sts">
        <div class="pt-stb is-hi"><small>회복 1당</small><b>${perOne(row)}</b><small>메소</small></div>
        <div class="pt-stb"><small>개당 가격</small><b>${formatCount(row.price)}</b><small>${SOURCE_NAME[row.source]}</small></div>
        <div class="pt-stb"><small>1만 회복</small><b>${costText(row)}</b><small>메소</small></div>
      </div>
      <div class="pt-cmps">
        <p class="pt-plab"><b>어디서 사면 싸요?</b></p>
        ${opts.map((opt) => `<div class="pt-cmp${opt.key === row.source ? " is-best" : ""}${opt.key === "myo" && !state.useMyo ? " is-off" : ""}">
          <span class="pt-cmp-who">${opt.who}<b>${SOURCE_NAME[opt.key]}</b></span>
          <span class="pt-tk" aria-hidden="true"><i style="width:${Math.max(8, Math.round((opt.price / top) * 100))}%"></i></span>
          <span class="pt-cmp-num"><b>${formatCount(opt.price)}</b><small>1만 회복 ${formatCount(Math.round((opt.price / row.recover) * UNIT))}</small></span>
          <small class="pt-cmp-where">${escapeHtml(opt.where)}</small>
        </div>`).join("")}
      </div>
      ${marketField(potion, row.source === "market", "개당 메소")}
      ${potion.extra ? `<p class="pt-note">추가 효과 · ${escapeHtml(potion.extra)}</p>` : ""}
      <button type="button" class="pt-b3 is-green" data-detail-close>확인했어요!</button>`;
  }

  function openDetail(id) {
    paintDetail(id);
    const row = lastRows.find((item) => item.potion.id === id);
    sfx(row?.rank === 1 ? "fanfare" : "mid");
    if (!detail.open) detail.showModal();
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
      <div class="pt-slots">
        ${Array.from({ length: pick.count }, (_, index) => `<span class="pt-slot">${icon(pick.potion, 32)}${index === 0 ? usedNpc(pick.potion, pick.source) : ""}</span>`).join("")}
        <b class="pt-qty">×${pick.count}</b>
        <span class="pt-set-name"><strong>${escapeHtml(pick.potion.name)}${sourceMark(pick.source)}</strong><small>${unit} ${formatCount(pick.recover)}${pick.count > 1 ? ` × ${pick.count} = ${formatCount(pick.recover * pick.count)}` : ""} · 개당 ${formatCount(pick.price)}</small></span>
      </div>
      <span class="pt-set-pct${pick.danger ? " is-risky" : ""}"><b>${pick.percent.toLocaleString("ko-KR")}%</b> 세팅 · ${unit} ${formatCount(pick.keep)} 아래면 먹음</span>
      <span class="pt-set-cost">${coin}<b>${formatCount(pick.cost)}</b><small>메소 / 피격 1번</small></span>
      <p class="pt-set-note">${note}</p>
      ${pick.danger ? `<p class="pt-set-danger"><b>${unit} ${formatCount(pick.danger[0])}~${formatCount(pick.danger[1])}</b>일 때는 펫이 물약을 안 먹어요. 이때 ${formatCount(pick.danger[1] + 1)} 미만 피해를 맞으면 죽을 수 있어요.</p>` : ""}
      ${pick.potion.unsure ? '<p class="pt-set-warn">회복량을 해외판 자료로 넣은 물약이에요. 게임에서 회복량을 한 번 확인해 주세요.</p>' : ""}`;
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

  function optionCard(slot, pair, shown, win, plan, labels) {
    const answer = riskAnswer(slot, pair.risky);
    const question = riskQuestion(slot, pair, answer, plan);
    const unit = state.planKind.toUpperCase();
    const head = `<h3>${labels.tag}${shown?.danger ? '<em class="pt-set-flag is-risky">아슬</em>' : ""}</h3><span class="pt-set-desc">${labels.desc}</span>`;
    if (!shown) return `<article class="pt-set is-${slot} is-none">${head}<p class="pt-set-note">${labels.none}</p>${question}</article>`;
    return `<article class="pt-set is-${slot}${win ? " is-win" : ""}${shown.danger ? " is-risky" : ""}">
      ${win ? '<span class="pt-recm">추천!</span>' : ""}
      ${head}
      ${optionBody(shown, unit, shown.danger ? labels.riskyNote : labels.note)}
      ${question}
    </article>`;
  }

  function syncMaxInputs() {
    root.querySelectorAll("[data-max]").forEach((input) => {
      if (document.activeElement === input) return;
      const value = input.dataset.max === "hp" ? state.maxHp : state.maxMp;
      input.value = value ?? "";
      input.classList.remove("is-invalid");
    });
  }

  function paintPlan() {
    const kind = state.planKind;
    const name = kind.toUpperCase();
    const box = root.querySelector("[data-plan]");
    root.querySelector(".pt-pet").dataset.planKind = kind;
    root.querySelectorAll("button[data-plan-kind]").forEach((button) => button.setAttribute("aria-selected", String(button.dataset.planKind === kind)));
    root.querySelector("[data-pet-max-label]").textContent = `내 최대 ${name}`;
    const chip = root.querySelector("[data-pet-max-chip]");
    chip.textContent = `최대 ${name}`;
    chip.className = `is-${kind}`;
    const petMax = root.querySelector("[data-pet-max]");
    petMax.dataset.max = kind;
    petMax.setAttribute("aria-label", `내 최대 ${name}`);
    petMax.placeholder = kind === "hp" ? "예: 10000" : "예: 12000";
    syncMaxInputs();
    root.querySelector("[data-target-label]").textContent = `목표 ${name}`;
    const targetInput = root.querySelector("[data-target]");
    targetInput.setAttribute("aria-label", `목표 ${name}`);
    if (document.activeElement !== targetInput) targetInput.value = state.target[kind] ?? "";
    root.querySelector("[data-presets]").innerHTML = TARGET_PRESETS[kind]
      .map((preset) => `<button type="button" class="pt-key" data-preset="${preset.value}" aria-pressed="${state.target[kind] === preset.value}"><span>${preset.label}</span><em>${preset.sub}</em></button>`)
      .join("");

    const maxValue = kind === "hp" ? state.maxHp : state.maxMp;
    const target = state.target[kind];
    if (!maxValue || !target) {
      box.innerHTML = `<section class="pt-panel pt-plan-wait"><b>${!maxValue ? `내 최대 ${name}` : `목표 ${name}`}를 적어 주세요</b><span>적으면 권장 %와 먹일 물약을 보여 줘요.${kind === "hp" ? " 목표 HP는 <b>받는 피해가 이 값 미만</b>일 때의 값이에요(예: 파풀라투스 4,000)." : ""}</span></section>`;
      return;
    }
    const plan = petPlan(POTIONS, { kind, target, max: max(), useMyo: state.useMyo, markets });
    if (plan.percent == null) {
      box.innerHTML = `<section class="pt-panel pt-plan-wait is-error"><b>펫 물약 %로 맞출 수 없어요</b><span>목표 ${name}(${formatCount(target)})가 최대 ${name}(${formatCount(maxValue)})의 ${PET_MAX}%보다 커요. 최대 ${name}를 올리거나 목표를 낮춰 보세요.</span></section>`;
      return;
    }
    // 카드에 보일 물약: "자신 있어요"면 아슬한 물약, 아니면 딱 맞는 물약
    const shownOf = (slot) => (riskAnswer(slot, plan[slot].risky) === "yes" ? plan[slot].risky : plan[slot].fit);
    const safe = shownOf("safe");
    const value = shownOf("value");
    // 게이지에 아슬한 세팅의 위험 구간 표시(카드에 보이는 것 우선, 없으면 질문 중인 것)
    const low = [safe, value, plan.safe.risky, plan.value.risky].find((option) => option?.danger) ?? null;
    const exact = (target / maxValue) * 100;
    // 추천: 더 싼 쪽(같으면 안전)
    const safeWin = Boolean(safe) && (!value || safe.cost <= value.cost);
    const valueWin = Boolean(value) && !safeWin;
    box.innerHTML = `
      <div class="pt-rec">
        <div class="pt-recn"><small>권장 펫 물약 %</small><b>${plan.percent.toLocaleString("ko-KR")}%</b></div>
        <div class="pt-hpb" style="--p:${plan.percent}%${low ? `; --low:${low.percent}%` : ""}" aria-hidden="true"><i></i>${low ? "<s></s>" : ""}<u></u><span>${name} ${formatCount(plan.keep)} 아래면 마셔요</span></div>
        <p class="pt-rec-copy">${formatCount(target)} ÷ ${formatCount(maxValue)} = ${exact.toLocaleString("ko-KR", { maximumFractionDigits: 2 })}% → ${PET_STEP}% 단위로 올려 <b>${plan.percent}%</b></p>
        <p class="pt-rec-need">${name}가 1까지 떨어져도 먹은 뒤 <b>${formatCount(plan.keep)}</b> 이상이 돼야 펫이 또 먹지 않아요. 한 개로 <b>${formatCount(plan.keep - 1)}</b> 이상 채우면 안전 세팅이에요.</p>
        ${low ? `<p class="pt-rec-low"><i aria-hidden="true"></i>${low.percent}%로 낮추면 ${name} ${formatCount(low.danger[0])}~${formatCount(low.danger[1])}에서 펫이 안 먹어요</p>` : ""}
      </div>
      <div class="pt-pc2">
        ${optionCard("safe", plan.safe, safe, safeWin, plan, { tag: "안전 세팅", desc: "한 개로 딱 채워요", note: "한 번 먹으면 바로 채워져요. 스킬이 끊겨도 안 죽어요.", riskyNote: "한 번 먹으면 바로 채워져요.", none: `${plan.percent}%에서 한 개로 ${formatCount(plan.keep - 1)} 이상 채우는 물약이 없어요. 거래소 가격을 적어 보세요.` })}
        ${optionCard("value", plan.value, value, valueWin, plan, { tag: "가성비 세팅", desc: "같은 물약 두 개로 채워요", note: "피격 뒤 하나, 스킬을 쓸 때 하나 더 먹어야 채워져요. 스킬이 끊기면 위험해요.", riskyNote: "피격 뒤 하나, 스킬을 쓸 때 하나 더 먹어야 채워져요. 스킬이 끊기면 위험해요.", none: `${plan.percent}%에 두 개로 딱 맞는 물약이 없어요.` })}
      </div>`;
  }

  // ── 순위·거래소 칸 ──────────────────────────────────────
  function paint({ animate = false } = {}) {
    const m = max();
    const tab = TABS.find((item) => item.id === state.tab);
    page.dataset.tone = state.tab;
    for (const item of TABS) {
      const count = rankPotions(POTIONS, { tab: item.id, useMyo: state.useMyo, max: m, markets }).rows.length;
      root.querySelector(`[data-tab-count="${item.id}"]`).textContent = String(count);
    }
    root.querySelectorAll("[data-tab]").forEach((button) => {
      const on = button.dataset.tab === state.tab;
      button.setAttribute("aria-selected", String(on));
      button.tabIndex = on ? 0 : -1;
    });
    root.querySelector("[data-myo]").setAttribute("aria-checked", String(state.useMyo));
    root.querySelector("[data-myo-thumb]").textContent = state.useMyo ? "ON" : "OFF";

    // 히어로
    const hero = HERO[state.tab];
    root.querySelector("[data-kick]").textContent = hero.kick;
    root.querySelector("[data-t1]").textContent = hero.t1;
    root.querySelector("[data-ribbon]").textContent = hero.ribbon;
    const heroImg = root.querySelector("[data-hero-img]");
    const heroSrc = potionIcon({ id: hero.id });
    if (heroImg.getAttribute("src") !== heroSrc) heroImg.src = heroSrc;

    // 회복량 버튼: 버튼마다 해당 개수, 0개면 누를 수 없게
    const steps = stepsOf(state.tab);
    const minNow = state.min[state.tab];
    root.querySelector("[data-min-sub]").textContent = state.tab === "both" ? "한 개에 HP·MP를 각각 이만큼 이상 채우는 것만" : `한 개에 ${state.tab.toUpperCase()}를 이만큼 이상 채우는 것만`;
    root.querySelector("[data-min-chips]").innerHTML = steps
      .map((value, index) => {
        const count = rankPotions(POTIONS, { tab: state.tab, useMyo: state.useMyo, max: m, minRecover: value, markets }).rows.length;
        const on = value === minNow;
        const plus = value && index === steps.length - 1 ? "+" : "";
        return `<button type="button" role="radio" class="pt-key" data-min="${value}" aria-checked="${on}" tabindex="${on ? 0 : -1}"${count || on ? "" : " disabled"} style="--i:${index}" aria-label="${value ? `${formatCount(value)} 이상` : "전체보기"} ${count}개"><span>${stepLabel(value)}${plus}</span><em>${count}</em></button>`;
      })
      .join("");

    const { rows, hidden } = rankPotions(POTIONS, { tab: state.tab, useMyo: state.useMyo, max: m, minRecover: minNow, markets });
    lastRows = rows;
    root.querySelector("[data-stats]").innerHTML = [
      ["집계", `${rows.length}종`],
      ["1위", rows[0] ? escapeHtml(rows[0].potion.name) : "-"],
      ["묘묘", state.useMyo ? "ON" : "OFF"],
    ].map(([label, value]) => `<span class="pt-stat">${label} <b>${value}</b></span>`).join("");
    const marks = [state.useMyo && '<em class="pt-myo-mark">(묘묘)</em>', Object.keys(markets).length && '<em class="pt-market-mark">(거래소)</em>'].filter(Boolean);
    root.querySelector("[data-legend]").innerHTML = `<b>${escapeHtml(tab.hint)}</b> · 숫자가 작을수록 싸게 채워요${marks.length ? ` · ${marks.join("·")} = 그곳이 더 쌈` : ""}`;

    const podiumBox = root.querySelector("[data-podium]");
    podiumBox.innerHTML = rows.length
      ? rows.slice(0, PODIUM).map((row, index) => loot(row, index, state.tab, marketField(row.potion, row.source === "market"))).join("")
      : `<section class="pt-panel pt-empty"><b>조건에 맞는 물약이 없어요</b><span>최소 회복량을 낮추거나 최대 HP·MP를 적어 보세요.</span>${minNow ? '<button type="button" class="pt-b3" data-min-reset>전체보기</button>' : ""}</section>`;
    podiumBox.classList.toggle("is-animate", animate);

    const rest = rows.slice(PODIUM);
    const shown = state.listAll ? rest : rest.slice(0, LIST_FOLD);
    root.querySelector("[data-rest]").hidden = !rest.length;
    list.innerHTML = shown.map((row, index) => rowHtml(row, state.tab, index)).join("");
    list.classList.toggle("is-animate", animate);
    const more = root.querySelector("[data-list-more]");
    more.hidden = rest.length <= LIST_FOLD;
    more.textContent = state.listAll ? "접기" : `나머지 ${rest.length - LIST_FOLD}개 더 보기`;
    more.setAttribute("aria-expanded", String(state.listAll));

    const note = root.querySelector("[data-hidden-note]");
    note.hidden = !hidden;
    if (hidden) note.innerHTML = `% 회복 물약 <b>${hidden}개</b>(혼스터·마나불·엘릭서 등)는 위 조건판에 최대 ${state.tab === "both" ? "HP·MP" : state.tab.toUpperCase()}를 적으면 순위에 들어가요.`;

    // 거래소 카드: 이 탭에서 회복하는 거래소 전용 물약(잠김 → 적으면 열림), 펼치면 이 탭 물약 전부
    const tabPotions = POTIONS.filter((potion) => recoversIn(potion, state.tab));
    const needs = (state.marketAll ? tabPotions : tabPotions.filter((potion) => potion.market)).slice().sort((a, b) => Number(Boolean(b.market)) - Number(Boolean(a.market)));
    root.querySelector("[data-market-grid]").innerHTML = needs
      .map((potion, index) => {
        const on = Boolean(markets[potion.id]);
        const locked = !on && potion.market;
        const extra = potion.price ? `· 상점 ${formatCount(potion.price)}` : potion.extra ? `· ${escapeHtml(potion.extra)}` : "";
        return `<div class="pt-exc${on ? " is-open" : ""}${locked ? " is-dim" : ""}" data-exc="${potion.id}" style="--i:${Math.min(index, 12)}">
          ${on ? '<span class="pt-stt is-on">입력됨</span>' : potion.market ? '<span class="pt-stt">잠김</span>' : ""}
          <span class="pt-slot">${icon(potion, 36)}${locked ? LOCK_SVG : ""}</span>
          <span class="pt-nx"><b>${escapeHtml(potion.name)}</b><small>${escapeHtml(recoverDesc(potion))} ${extra}</small></span>
          ${marketField(potion, false, "가격 적기")}
        </div>`;
      })
      .join("");
    const marketMore = root.querySelector("[data-market-more]");
    marketMore.textContent = state.marketAll ? "접기" : `모든 물약 거래소 가격 적기 (${tabPotions.length}개)`;
    marketMore.setAttribute("aria-expanded", String(state.marketAll));
    const marketNoteBox = root.querySelector("[data-market-note]");
    marketNoteBox.hidden = !marketNote;
    marketNoteBox.textContent = marketNote;

    paintPlan();
    if (detail.open) paintDetail(Number(detail.dataset.item));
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
    // 자세히 창에서 적었으면 창 안에서만 반짝, 아니면 순위 카드·줄(없으면 거래소 카드)
    if (detail.open) {
      detail.querySelector(".pt-gf.is-market")?.classList.add("is-flash");
      return;
    }
    const card = root.querySelector(`.pt-pod [data-market="${id}"], .pt-list [data-market="${id}"]`)?.closest(".pt-loot, .pt-shop") ?? root.querySelector(`[data-exc="${id}"]`);
    if (card) {
      card.classList.add("is-flash");
      if (wasRank) card.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      burstAt(card, ["#7ee0d0", "#ffe28a", "#ffffff"], 14, 0.6);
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
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  function pickTab(id) {
    state.tab = id;
    state.listAll = false;
    paint({ animate: true });
  }

  root.addEventListener("click", (event) => {
    const tabButton = event.target.closest("button[data-tab]");
    if (tabButton) {
      if (tabButton.dataset.tab !== state.tab) {
        sfx("tick");
        pickTab(tabButton.dataset.tab);
      }
      return;
    }
    if (event.target.closest("[data-hpot]")) {
      // 큰 물약 흔들기(장식): 다시 누르면 처음부터 흔든다
      const bottle = root.querySelector("[data-hbot]");
      bottle.classList.remove("is-shake");
      void bottle.offsetWidth;
      bottle.classList.add("is-shake");
      sfx("check");
      if (!reduced()) burstAt(bottle, ["#ffe28a", "#ffffff", "#ff9a6b", "#c9a6ff"], 18, 0.9);
      return;
    }
    const kindButton = event.target.closest("button[data-plan-kind]");
    if (kindButton) {
      if (kindButton.dataset.planKind !== state.planKind) {
        state.planKind = kindButton.dataset.planKind;
        sfx("tick");
        paint();
      }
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
      root.querySelector(`.pt-set.is-${slot} [data-risk]`)?.focus();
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
        state.listAll = false;
        sfx("tick");
        paint({ animate: true });
        root.querySelector(`[data-min="${value}"]`)?.focus();
      }
      return;
    }
    if (event.target.closest("[data-min-reset]")) {
      state.min[state.tab] = 0;
      sfx("tick");
      paint({ animate: true });
      return;
    }
    if (event.target.closest("[data-myo]")) {
      state.useMyo = !state.useMyo;
      sfx(state.useMyo ? "check" : "uncheck");
      paint({ animate: true });
      return;
    }
    if (event.target.closest("[data-list-more]")) {
      state.listAll = !state.listAll;
      sfx("tick");
      paint();
      return;
    }
    if (event.target.closest("[data-market-more]")) {
      state.marketAll = !state.marketAll;
      sfx("tick");
      paint();
      return;
    }
    const open = event.target.closest("[data-detail]");
    if (open) {
      openDetail(Number(open.dataset.detail));
      return;
    }
    if (event.target.closest("[data-detail-close]")) {
      sfx("uncheck");
      detail.close();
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
  // 창 바깥(어두운 곳)을 누르면 닫힘
  for (const box of [dialog, detail]) {
    box.addEventListener("click", (event) => {
      if (event.target === box) box.close();
    });
  }

  root.addEventListener("keydown", (event) => {
    const market = event.target.closest("[data-market]");
    if (market && event.key === "Enter") {
      event.preventDefault();
      market.blur(); // blur 에서 저장
      return;
    }
    if (market && event.key === "Escape") {
      // 적던 값만 되돌리고, 자세히 창은 닫지 않는다
      event.preventDefault();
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
    const tabButton = event.target.closest("button[data-tab]");
    if (!tabButton || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    const index = TABS.findIndex((tab) => tab.id === tabButton.dataset.tab);
    const next = TABS[(index + (event.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
    sfx("tick");
    pickTab(next.id);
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
    const nextField = event.relatedTarget?.closest?.("[data-market]");
    const next = nextField?.dataset.market;
    const zone = nextField?.closest?.(".pt-pod, .pt-list, .pt-ex, .pt-detail");
    const zoneSelector = zone ? `.${[...zone.classList].find((name) => ["pt-pod", "pt-list", "pt-ex", "pt-detail"].includes(name))}` : "";
    commitMarket(market).then(() => {
      if (!next || !zoneSelector || !root.isConnected) return;
      const again = root.querySelector(`${zoneSelector} [data-market="${next}"]`);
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
