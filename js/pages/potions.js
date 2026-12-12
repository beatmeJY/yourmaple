import { escapeHtml, formatCount, readBig } from "../format.js";
import { POTIONS, SHOP_NPCS, npcIcon, potionIcon } from "../potion-data.js";
import { ALCHEMIST_RATE, petPlan, rankPotions, PET_MAX, PET_STEP } from "../potion-calc.js";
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
// 회복량 버튼(2026-11-29 사용자 요청): 너무 적게 회복하는 물약은 의미가 없어 기준 이상만 본다. 0 = 전체.
// HP·MP 함께 탭은 HP 기준을 HP·MP 각각에 쓴다.
const MIN_STEPS = {
  hp: [0, 300, 500, 1000, 2000, 4000, 5000],
  mp: [0, 300, 1000, 2000, 4000, 5000, 8000],
};
const DEFAULT_MIN = 300;
// 직접 적은 최소 회복량(버튼에 없는 값): 1 ~ 99,999
const isCustomMin = (value) => Number.isInteger(value) && value > 0 && value < 100000;
const stepsOf = (tab) => (tab === "mp" ? MIN_STEPS.mp : MIN_STEPS.hp);
const stepLabel = (value) => (value === 0 ? "전체" : value >= 10000 ? `${value / 10000}만` : value >= 1000 ? `${(value / 1000).toLocaleString("ko-KR")}천` : String(value));
// 목표 HP 빠른 입력: 보스 그림 + 피격 피해(사용자 값). 이 피해 미만이면 맞아도 HP 1 이상이 남게 맞춘다.
// 2026-11-29 사용자 요청: 파풀라투스 4천·분리 후 5천, 피아누스 왼쪽 4천·오른쪽 5천. 처음엔 아무것도 고르지 않는다.
// fallback: 게임 그림 서버를 못 쓰면 대신 보여 줄 사이트 그림, flip: 좌우 뒤집기
const MOB_ART = (id) => `https://maplestory.io/api/GMS/83/mob/${id}/render/stand`;
const BOSS_PRESETS = [
  { value: 4000, name: "파풀라투스", src: "img/papulatus.png" },
  { value: 5000, name: "파풀라투스 분리 후", src: MOB_ART(8500002), fallback: "img/papulatus.png" },
  { value: 4000, name: "피아누스 왼쪽", src: "img/pianus.png" },
  { value: 5000, name: "피아누스 오른쪽", src: MOB_ART(8520000), fallback: "img/pianus.png", fallbackFlip: true },
];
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
  return list.join("");
}

const sourceMark = (source) => (source === "myo" ? '<em class="pt-myo-mark">(묘묘)</em>' : source === "market" ? '<em class="pt-market-mark">(거래소)</em>' : "");
const nameWithMark = (row) => `${escapeHtml(row.potion.name)}${sourceMark(row.source)}`;
// 1당 메소: 1 근처에서 순위가 갈리므로 소수 셋째 자리까지(1.006 · 1.009 · 1.010)
const perOne = (row) => row.perUnit.toLocaleString("ko-KR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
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
// hover = true 면 마우스를 대면 회복량·가격·파는 곳 말풍선(2026-11-29 사용자 요청). 자세히 창 큰 그림은 false.
const icon = (potion, size, hover = true) => `<img class="pt-icon" src="${escapeHtml(potionIcon(potion))}" alt="" width="${size}" height="${size}" loading="lazy"${hover ? ` data-ptip="${potion.id}"` : ""} />`;

// 2026-11-29 v2 디자인(사용자 디자인, 기능은 그대로): 히어로 큰 물약·구슬 탭 3개·조건판·펫 세팅 한 줄·상위 5개 보상 카드·6위부터 줄·거래소 카드·물약 자세히 창.
// 디자인의 색 병 그림 대신 실제 아이템 그림을 쓴다(사용자 결정: HP 빨간 포션·MP 파란 포션·함께 수박, 펫 세팅은 허스키).
const HERO = {
  hp: { id: 2000000, kick: "POTION EFFICIENCY · HP", t1: "HP 물약", ribbon: "회복 1에 드는 메소, 작을수록 이득!" },
  mp: { id: 2000003, kick: "POTION EFFICIENCY · MP", t1: "MP 물약", ribbon: "회복 1에 드는 메소, 작을수록 이득!" },
  both: { id: 2001000, kick: "POTION EFFICIENCY · HP+MP", t1: "HP·MP 함께", ribbon: "HP+MP 1 회복에 드는 메소, 작을수록 이득!" },
};
const HUSKY = "https://maplestory.io/api/GMS/83/pet/5000006/render/stand0";
// 카드로 보여 줄 순위 수: PC 10개, 좁은 화면(모바일)은 1위만 카드로 두고 나머지는 줄 목록(2026-11-29 사용자 요청)
const PODIUM_WIDE = 10;
const PODIUM_NARROW = 1;
const NARROW = 760;
// 1당 메소가 무슨 값인지 처음 보는 사람도 알게 붙이는 이름
const PER_LABEL = { hp: "HP 1 회복당", mp: "MP 1 회복당", both: "HP+MP 1 회복당" };
const LIST_FOLD = 5;
// 거래소 칸 왼쪽 작은 저울(2026-11-29 사용자 요청: 노란 꼬리표 대신 아이콘+흐린 금색 글자)
const SCALE_SVG = '<svg class="pt-scale" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18M7 21h10M5 7h14M5 7l-3 7a3.5 3.5 0 0 0 6 0zM19 7l-3 7a3.5 3.5 0 0 0 6 0z"/></svg>';
const LOCK_SVG = '<svg class="pt-lock" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M7 11V8a5 5 0 0 1 10 0v3" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/><rect x="4.5" y="11" width="15" height="10" rx="3" fill="#ffd75e" stroke="#8a5a00" stroke-width="1.5"/><circle cx="12" cy="16" r="1.7" fill="#8a5a00"/></svg>';

// 이 탭에서 회복하는 물약인지(거래소 카드용)
const recoversIn = (potion, tab) =>
  tab === "both" ? Boolean((potion.hp || potion.hpPct) && (potion.mp || potion.mpPct)) : Boolean(potion[tab] || potion[`${tab}Pct`]);
// 거래소 카드 설명: 고정량은 숫자, % 물약은 %
// 알케미스트를 켜면 고정량을 ×1.5 로 보여 준다(화면이 paint 때 맞춰 둠)
let alchemistOn = false;
const flatOf = (value) => formatCount(alchemistOn ? Math.floor(value * ALCHEMIST_RATE) : value);
const recoverDesc = (potion) =>
  [potion.hp ? `HP ${flatOf(potion.hp)}` : potion.hpPct ? `HP ${potion.hpPct}%` : "", potion.mp ? `MP ${flatOf(potion.mp)}` : potion.mpPct ? `MP ${potion.mpPct}%` : ""].filter(Boolean).join(" · ");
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
  // 카드에는 회복량·1당 메소·개당 가격만. 파는 마을·NPC는 카드를 누르면 자세히 창에서 보여 준다.
  return `
    <article class="pt-loot is-g${Math.min(index + 1, 4)}" style="--i:${index}" data-detail="${potion.id}">
      ${index === 0 ? '<span class="pt-rays" aria-hidden="true"></span>' : ""}
      <span class="pt-rib">${row.rank}위</span>
      <span class="pt-lslot">${icon(potion, 44)}${usedNpc(potion, row.source)}</span>
      <h3><button type="button" class="pt-nmb" data-detail="${potion.id}" aria-label="${escapeHtml(potion.name)}, ${row.rank}위, ${PER_LABEL[tab]} ${perOne(row)}메소 · 파는 곳 보기">${nameWithMark(row)}</button></h3>
      <span class="pt-lsub">${recoverText(row, tab)}</span>
      <span class="pt-lnum"><small>${PER_LABEL[tab]}</small><b>${perOne(row)}</b><small>메소</small></span>
      <span class="pt-lfoot">${coin}${formatCount(row.price)}${srcChip(row.source)}</span>
      ${market}
    </article>`;
}

export function render(root) {
  const stored = readJson(STORE_KEY);
  const state = {
    tab: TABS.some((tab) => tab.id === stored.tab) ? stored.tab : "hp",
    // 2026-11-29 사용자 요청: 묘묘 상점은 기본 켜짐, 최소 회복량은 기본 300 이상.
    // 예전 저장값(v 없음)은 고르지 않아도 꺼짐·전체가 저장됐으므로 무시하고, 새로 고른 값만 기억한다.
    useMyo: stored.v >= 2 ? stored.useMyo !== false : true,
    // 나이트로드 알케미스트(2026-12-12 사용자 요청): 고정량 물약 회복량 ×1.5, 기본 꺼짐
    alchemist: stored.alchemist === true,
    maxHp: readMax(stored.maxHp),
    maxMp: readMax(stored.maxMp),
    min: Object.fromEntries(TABS.map((tab) => [tab.id, stored.v >= 2 && (stepsOf(tab.id).includes(stored.min?.[tab.id]) || isCustomMin(stored.min?.[tab.id])) ? stored.min[tab.id] : DEFAULT_MIN])),
    planKind: stored.planKind === "mp" ? "mp" : "hp",
    // 목표는 v 3부터 기억한다(예전엔 고르지 않아도 4000이 저장돼 파풀라투스가 눌린 채로 열렸다).
    target: stored.v === 3 ? { hp: readMax(stored.target?.hp), mp: readMax(stored.target?.mp) } : { hp: null, mp: null },
    // 고른 보스(같은 피해 보스가 둘이라 값만으로는 못 가림)
    boss: stored.v === 3 && Number.isInteger(stored.boss) ? stored.boss : null,
    // 고른 세팅(없으면 가장 싼 것): { hp: "퍼센트:물약:개수", mp: … }
    // 한 번에 위험 시작 값 이상 맞는지 라디오(true = 아니요·더 싸게, 기본): { hp: true|false, mp: … }
    brave: { hp: stored.brave?.hp !== false, mp: stored.brave?.mp !== false },
    pick: { hp: typeof stored.pick?.hp === "string" ? stored.pick.hp : null, mp: typeof stored.pick?.mp === "string" ? stored.pick.mp : null },
    // 화면에서만: 카드 아래 목록 전부 펼침, 거래소 카드 전부 보기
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
      <!-- 펫 물약 세팅은 맨 위(2026-12-09 사용자 요청) -->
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
            <div class="pt-plab"><b>나로 알케미스트</b></div>
            <button type="button" class="pt-pill pt-myo pt-alch is-pet" data-alchemist role="switch" aria-checked="${state.alchemist}" title="나이트로드 알케미스트: 고정량 물약을 50% 더 회복해요(% 물약은 그대로)"><span class="pt-alch-icon" aria-hidden="true">×1.5</span><span class="pt-pill-l">알케미스트<small>고정 물약 +50%</small></span><b data-alchemist-thumb></b></button>
          </div>
          <div class="pt-prow">
            <div class="pt-plab"><b>내 최대치</b></div>
            <div class="pt-maxes">
              <label class="pt-gf pt-gf-max is-hp"><i class="is-hp">HP</i><input data-max="hp" inputmode="numeric" autocomplete="off" placeholder="최대 HP" aria-label="내 최대 HP" /></label>
              <label class="pt-gf pt-gf-max is-mp"><i class="is-mp">MP</i><input data-max="mp" inputmode="numeric" autocomplete="off" placeholder="최대 MP" aria-label="내 최대 MP" /></label>
            </div>
          </div>
          <div class="pt-prow">
            <div class="pt-plab"><b data-target-label>목표 HP</b></div>
            <label class="pt-gf"><i class="is-target">목표</i><input data-target inputmode="numeric" autocomplete="off" placeholder="예: 4000" aria-label="목표 HP" /></label>
          </div>
          <div class="pt-prow pt-boss-row" data-boss-row>
            <div class="pt-plab"><b>보스 피격으로 고르기</b></div>
            <div class="pt-bosses" role="group" aria-label="보스 피격 피해로 목표 HP 고르기" data-presets></div>
          </div>
        </div>
        <div class="pt-plan-out" data-plan aria-live="polite"></div>
      </section>

      <header class="pt-hero">
        <div class="pt-hero-copy">
          <p class="pt-kick" data-kick></p>
          <h1><span data-t1></span><span>가성비 순위</span></h1>
          <p class="pt-ribbon" data-ribbon></p>
        </div>
        <button type="button" class="pt-hpot" data-hpot aria-label="물약 흔들기">
          <span class="pt-hglow" aria-hidden="true"></span><span class="pt-ped" aria-hidden="true"></span>
          <span class="pt-hbot" data-hbot aria-hidden="true"><img data-hero-img src="${escapeHtml(potionIcon({ id: HERO[state.tab].id }))}" alt="" decoding="async" /></span>
          <i class="pt-tw is-1" aria-hidden="true"></i><i class="pt-tw is-2" aria-hidden="true"></i><i class="pt-tw is-3" aria-hidden="true"></i>
        </button>
        <!-- 순위 조건(2026-11-29 사용자 요청): 따로 판 없이 머리말 아래 알약 한 줄. 최대 HP·MP는 내 캐릭터 값이라 펫 세팅으로 옮김 -->
        <div class="pt-bar" role="group" aria-label="순위 보기 조건">
          <div class="pt-pill pt-mins" role="radiogroup" aria-labelledby="pt-min-title" data-min-sub>
            <span class="pt-pill-l" id="pt-min-title">최소 회복</span>
            <span class="pt-minkeys" data-min-chips></span>
            <label class="pt-mkin" data-min-custom-box><input data-min-custom inputmode="numeric" autocomplete="off" placeholder="직접" aria-label="최소 회복량 직접 적기" /><span data-min-custom-unit>이상</span></label>
          </div>
          <button type="button" class="pt-pill pt-myo" data-myo role="switch" aria-checked="${state.useMyo}" title="더 싸면 묘묘 상점 가격으로 계산해요"><span class="pt-myo-face" aria-hidden="true">${npcFace(MYO_SHOP.npc, MYO_SHOP.map)}</span><span class="pt-pill-l">묘묘</span><b data-myo-thumb></b></button>
          <button type="button" class="pt-pill pt-myo pt-alch" data-alchemist role="switch" aria-checked="${state.alchemist}" title="나이트로드 알케미스트: 고정량 물약을 50% 더 회복해요(% 물약은 그대로)"><span class="pt-alch-icon" aria-hidden="true">×1.5</span><span class="pt-pill-l">알케미스트<small>나로 · 고정 물약 +50%</small></span><b data-alchemist-thumb></b></button>
        </div>
      </header>

      <section class="pt-tray" role="tablist" aria-label="회복 종류">
        ${TABS.map((tab) => `<button type="button" role="tab" class="pt-orb is-${tab.id}" data-tab="${tab.id}" aria-selected="${tab.id === state.tab}">
          <span class="pt-og" aria-hidden="true"><span class="pt-lq"><i class="pt-w1"></i><i class="pt-w2"></i></span><span class="pt-shn"></span><img class="pt-gi" src="${escapeHtml(potionIcon({ id: HERO[tab.id].id }))}" alt="" width="56" height="56" decoding="async" /></span>
          <span class="pt-ol">${tab.label}</span>
          <em class="pt-oc" data-tab-count="${tab.id}"></em>
        </button>`).join("")}
      </section>


      <h2 class="pt-sech">가성비 순위 <small>이름을 누르면 자세히 볼 수 있어요</small></h2>
      <p class="pt-legend" data-legend></p>
      <section class="pt-pod" data-podium aria-label="효율 상위 5개"></section>
      <div class="pt-rest" data-rest>
        <h2 class="pt-sech"><span data-rest-title>11위부터</span> <small>회복 1당 메소가 작을수록 위</small></h2>
        <ol class="pt-list" data-list aria-label="나머지 물약 순위"></ol>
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
  // 화면 폭이 좁은지(모바일)에 따라 카드 수가 바뀌므로, 경계를 넘을 때만 다시 그린다
  const pageEl = root.querySelector(".pt-page");
  let narrow = pageEl.clientWidth <= NARROW;
  const podiumSize = () => (narrow ? PODIUM_NARROW : PODIUM_WIDE);
  const resizeWatch = new ResizeObserver(() => {
    if (!root.isConnected) return resizeWatch.disconnect();
    const now = pageEl.clientWidth <= NARROW;
    if (now !== narrow) {
      narrow = now;
      paint();
    }
  });
  resizeWatch.observe(pageEl);
  const max = () => ({ hp: state.maxHp, mp: state.maxMp });
  const historyOf = (id) => history.filter((row) => Number(row.item_id) === id);

  // 거래소 칸(고칠 수 있는 값은 이것뿐). 로그인 기록이 있으면 "기록 n" 버튼
  function marketField(potion, used, placeholder = "가격") {
    const value = markets[potion.id];
    const count = useLocal ? 0 : historyOf(potion.id).length;
    return `<label class="pt-gf is-market${used ? " is-used" : ""}${value ? "" : " is-empty"}">
      <i class="is-market" aria-hidden="true">${SCALE_SVG}<span>거래소</span></i>
      <input data-market="${potion.id}" inputmode="numeric" autocomplete="off" value="${value ? formatCount(value) : ""}" placeholder="${placeholder}" aria-label="${escapeHtml(potion.name)} 거래소 가격(개당 메소)" />
      <span class="pt-gf-unit" aria-hidden="true">메소</span>
      ${count ? `<button type="button" class="pt-market-log" data-market-log="${potion.id}" aria-label="${escapeHtml(potion.name)} 거래소 가격 기록 ${count}개">기록 ${count}</button>` : ""}
    </label>`;
  }

  function rowHtml(row, tab, index) {
    const { potion } = row;
    return `
    <li class="pt-shop${potion.malaysia ? " is-malaysia" : ""}" style="--i:${Math.min(index, 20)}; --ratio:${(row.ratio * 100).toFixed(1)}%">
      <span class="pt-rkb" aria-label="${row.rank}위"><b>${row.rank}</b><small>위</small></span>
      <span class="pt-slot">${icon(potion, 36)}</span>
      <button type="button" class="pt-info" data-detail="${potion.id}" aria-label="${escapeHtml(potion.name)}, ${row.rank}위, ${PER_LABEL[tab]} ${perOne(row)}메소 · 파는 곳 보기">
        <b>${nameWithMark(row)}</b>
        <small>${recoverText(row, tab)}${badges(potion)}</small>
      </button>
      <span class="pt-cost">${usedNpc(potion, row.source)}${coin}<b>${formatCount(row.price)}</b>${srcChip(row.source)}</span>
      <span class="pt-gauge"><span class="pt-seg" aria-hidden="true"><i></i></span><b>${perOne(row)}</b><small>${PER_LABEL[tab]} 메소</small></span>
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
        <div class="pt-mart"><span class="pt-sparks" aria-hidden="true">${SPARKS}</span>${icon(potion, 44, false)}</div>
        <div>
          <p class="pt-kk">${row.rank}위</p>
          <h2 id="pt-detail-title">${nameWithMark(row)}</h2>
          <span class="pt-msub">${recoverText(row, state.tab)}</span>
          <span class="pt-badges">${badges(potion)}</span>
        </div>
      </div>
      <p class="pt-where">${row.source === "market" ? "" : npcFace(row.source === "myo" ? MYO_SHOP.npc : potion.npc, row.source === "myo" ? MYO_SHOP.map : potion.map)}<span><small>${row.source === "market" ? "사는 곳" : "파는 곳"}</small><b>${escapeHtml(whereOf(row))}</b></span></p>
      <div class="pt-sts">
        <div class="pt-stb is-hi"><small>${PER_LABEL[state.tab]}</small><b>${perOne(row)}</b><small>메소</small></div>
        <div class="pt-stb"><small>개당 가격</small><b>${formatCount(row.price)}</b><small>${SOURCE_NAME[row.source]}</small></div>
      </div>
      <div class="pt-cmps">
        <p class="pt-plab"><b>어디서 사면 싸요?</b></p>
        ${opts.map((opt) => `<div class="pt-cmp${opt.key === row.source ? " is-best" : ""}${opt.key === "myo" && !state.useMyo ? " is-off" : ""}">
          <span class="pt-cmp-who">${opt.who}<b>${SOURCE_NAME[opt.key]}</b></span>
          <span class="pt-tk" aria-hidden="true"><i style="width:${Math.max(8, Math.round((opt.price / top) * 100))}%"></i></span>
          <span class="pt-cmp-num"><b>${formatCount(opt.price)}</b><small>1당 ${(opt.price / row.recover).toLocaleString("ko-KR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })}</small></span>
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
  // 세팅 고르기: 안전(1회)·가성비(2회) 중 싼 것이 먼저 골라진다. 고른 것은 그 상황(% + 물약 + 개수)에만 기억한다.
  const optionKey = (option) => `${option.percent}:${option.potion.id}:${option.count}`;

  // 도움말: ? 동그라미에 마우스를 올리거나 눌러 초점을 주면 설명 말풍선(2026-11-29 사용자 요청: 큰 설명 글 대신)
  const tip = (html, label = "도움말") =>
    `<span class="pt-tip" tabindex="0" role="note" aria-label="${escapeHtml(label)}"><i aria-hidden="true">?</i><span class="pt-tip-box">${html}</span></span>`;

  // 세팅 한 줄(버튼): 물약 ×개수 · % · 펫이 먹는 HP(아슬하면 위험 구간) · 피격 1번 비용
  // shownPercent = 가운데 칸에 보이는 %. 줄의 %·먹는 HP는 가운데 칸 공통 정보라 줄에는 총 회복량을 쓰고,
  // 그 줄만 %가 다를 때(아슬한 세팅)만 %를 덧붙인다(2026-11-29 사용자 요청).
  function optionRow(option, index, picked, unit, shownPercent) {
    const key = optionKey(option);
    const on = key === picked;
    const name = `${escapeHtml(option.potion.name)}${option.count > 1 ? ` ×${option.count}` : ""}`;
    const total = `<span>${option.count}개 먹으면 <b>${unit} ${formatCount(option.recover * option.count)}</b> 회복</span>`;
    const own = option.percent !== shownPercent ? `<span> · ${option.percent.toLocaleString("ko-KR")}%에서 ${formatCount(option.keep)} 아래면 먹음</span>` : "";
    const range = option.danger ? ` · <em class="is-risk">${unit} ${formatCount(option.danger[0])}~${formatCount(option.danger[1])} 위험</em>` : "";
    // 안전 = 물약 1회 사용, 가성비 = 물약 2회 사용(스킬이 끊기면 죽을 수 있음) (2026-11-29 사용자 결정)
    const tag = (option.count === 1 ? '<em class="pt-set-flag is-safe">안전 · 1회</em>' : '<em class="pt-set-flag is-two">가성비 · 2회</em>')
      + (option.danger ? '<em class="pt-set-flag is-risky">아슬</em>' : "");
    const warn = option.count > 1 ? '<small class="is-warn">스킬 끊기면 죽을 수 있어요</small>' : "";
    const title = option.danger
      ? `${unit} ${formatCount(option.danger[0])}~${formatCount(option.danger[1])}일 때는 펫이 안 먹어요. 이때 ${formatCount(option.danger[1] + 1)} 미만 피해에도 죽을 수 있어요.`
      : option.count === 1 ? "물약 1회 사용: 한 개로 바로 채워요. 스킬이 끊겨도 안 죽어요." : "물약 2회 사용: 피격 뒤 하나, 스킬 쓸 때 하나 더 먹어야 해요. 스킬이 끊기면 죽을 수 있어요.";
    return `<button type="button" class="pt-opt${on ? " is-on" : ""}${option.danger ? " is-risky" : ""}" data-pick="${escapeHtml(key)}" aria-pressed="${on}" title="${escapeHtml(title)}" style="--i:${index}">
      <span class="pt-slots">${Array.from({ length: option.count }, (_, slot) => `<span class="pt-slot">${icon(option.potion, 28)}${slot === 0 ? usedNpc(option.potion, option.source) : ""}</span>`).join("")}</span>
      <span class="pt-set-name"><span class="pt-opt-top"><strong>${name}${sourceMark(option.source)}</strong><span class="pt-opt-tags">${index === 0 ? '<em class="pt-recm">가장 쌈</em>' : ""}${tag}</span></span><small class="pt-opt-rec">${total}${own}${range}</small>${warn}</span>
      <span class="pt-set-cost"><small>피격 1번당 물약값</small><span class="pt-set-amt">${coin}<b>${formatCount(option.cost)}</b></span></span>
    </button>`;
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
    // 지금 세팅 종류의 최대치 칸을 밝게(두 칸은 늘 함께 보이고, 순위의 % 물약 계산에도 쓰인다)
    root.querySelectorAll(".pt-gf-max").forEach((label) => label.classList.toggle("is-active", label.classList.contains(`is-${kind}`)));
    syncMaxInputs();
    root.querySelector("[data-target-label]").textContent = `목표 ${name}`;
    const targetInput = root.querySelector("[data-target]");
    targetInput.setAttribute("aria-label", `목표 ${name}`);
    if (document.activeElement !== targetInput) targetInput.value = state.target[kind] ?? "";
    // 보스 고르기는 HP 세팅에만. 목표를 손으로 바꿔 값이 달라지면 고른 보스도 풀린다.
    root.querySelector("[data-boss-row]").hidden = kind !== "hp";
    const picked = kind === "hp" && BOSS_PRESETS[state.boss]?.value === state.target.hp ? state.boss : null;
    root.querySelector("[data-presets]").innerHTML = kind !== "hp" ? "" : BOSS_PRESETS
      .map((boss, index) => `<button type="button" class="pt-boss" data-preset="${index}" aria-pressed="${picked === index}" aria-label="${escapeHtml(boss.name)}, 피격 ${formatCount(boss.value)}" title="${escapeHtml(boss.name)}">
          <span class="pt-boss-art"><img src="${boss.src}" alt="" loading="lazy" decoding="async"${boss.fallback ? ` data-fallback="${boss.fallback}"${boss.fallbackFlip ? " data-fallback-flip" : ""}` : ""} /></span>
          <em>피격 <b>${formatCount(boss.value)}</b></em>
        </button>`)
      .join("");

    const maxValue = kind === "hp" ? state.maxHp : state.maxMp;
    const target = state.target[kind];
    if (!maxValue || !target) {
      box.innerHTML = `<section class="pt-panel pt-plan-wait"><b>${!maxValue ? `내 최대 ${name}` : `목표 ${name}`}를 적어 주세요</b><span>적으면 권장 %와 먹일 물약을 보여 줘요.${kind === "hp" ? " 목표 HP는 <b>받는 피해가 이 값 미만</b>일 때의 값이에요(보스 그림을 누르면 그 피격 피해로 채워져요)." : ""}</span></section>`;
      return;
    }
    const plan = petPlan(POTIONS, { kind, target, max: max(), useMyo: state.useMyo, alchemist: state.alchemist, markets });
    if (plan.percent == null) {
      box.innerHTML = `<section class="pt-panel pt-plan-wait is-error"><b>펫 물약 %로 맞출 수 없어요</b><span>목표 ${name}(${formatCount(target)})가 최대 ${name}(${formatCount(maxValue)})의 ${PET_MAX}%보다 커요. 최대 ${name}를 올리거나 목표를 낮춰 보세요.</span></section>`;
      return;
    }
    // 아슬한 세팅이 있으면 가운데 칸에서 "한 번에 위험 시작 값 이상 맞는지(MP는 쓰는지)" 라디오로 묻고(2026-11-29 사용자 요청),
    // 아니요 = 아슬한(더 싼) 세팅, 네 = 딱 맞는 세팅만. 오른쪽에는 그 경우의 안전(1회)·가성비(2회)만 보인다.
    const riskies = [plan.safe.risky, plan.value.risky].filter(Boolean);
    const brave = riskies.length > 0 && state.brave[kind] !== false;
    const options = [brave ? plan.safe.risky ?? plan.safe.fit : plan.safe.fit, brave ? plan.value.risky ?? plan.value.fit : plan.value.fit]
      .filter(Boolean)
      .sort((a, b) => a.cost - b.cost || a.count - b.count);
    const dangerFrom = riskies.length ? Math.min(...riskies.map((option) => option.danger[0])) : null;
    const dangerTo = riskies.length ? Math.max(...riskies.map((option) => option.danger[1])) : null;
    if (!options.length && !riskies.length) {
      box.innerHTML = `<section class="pt-panel pt-plan-wait is-error"><b>맞는 물약이 없어요</b><span>${plan.percent}% 근처에서 한두 개로 ${name} ${formatCount(plan.keep)}까지 채우는 물약이 없어요. 거래소 가격을 적거나 묘묘 상점을 켜 보세요.</span></section>`;
      return;
    }
    const chosen = options.find((option) => optionKey(option) === state.pick[kind]) ?? options[0] ?? null;
    const chosenKey = chosen ? optionKey(chosen) : "";
    const shownPercent = chosen?.percent ?? plan.percent;
    // 아슬한 세팅은 위험 구간에서 펫이 안 먹으므로, 한 번에 그 시작 값 이상 맞으면(쓰면) 죽는다
    const question = riskies.length ? (kind === "mp" ? `한 번에 MP를 ${formatCount(dangerFrom)} 이상 쓰나요?` : `한 번에 ${formatCount(dangerFrom)} 이상 맞을 수 있나요?`) : "";
    const exact = (target / maxValue) * 100;
    const recHelp = [
      `${formatCount(target)} ÷ ${formatCount(maxValue)} = ${exact.toLocaleString("ko-KR", { maximumFractionDigits: 2 })}% → ${PET_STEP}% 단위로 올리면 <b>${plan.percent}%</b>`,
      `${name}가 1까지 떨어져도 먹은 뒤 <b>${formatCount(plan.keep)}</b> 이상이 돼야 펫이 또 먹지 않아요.`,
      "<b>안전</b> = 물약 1회 사용, <b>가성비</b> = 물약 2회 사용(스킬이 끊기면 죽을 수 있어요). 줄을 누르면 그 세팅으로 바뀌어요.",
      riskies.length ? `<em class="is-risk">더 싼 세팅은 ${name} ${formatCount(dangerFrom)}~${formatCount(dangerTo)}에서 펫이 물약을 안 먹어요(막대 빗금). 그때 ${kind === "mp" ? `MP를 ${formatCount(dangerFrom)} 이상 쓰면 모자라요` : `${formatCount(dangerFrom)} 이상 맞으면 죽어요`}.</em>` : "",
    ].filter(Boolean).map((line) => `<span>${line}</span>`).join("");
    const radio = riskies.length ? `
        <div class="pt-brave" role="radiogroup" aria-label="${question}">
          <button type="button" role="radio" class="is-yes" data-brave="1" aria-checked="${brave}" tabindex="${brave ? 0 : -1}">아니요 · 더 싸게</button>
          <button type="button" role="radio" class="is-no" data-brave="0" aria-checked="${!brave}" tabindex="${brave ? -1 : 0}">네 · 안전하게</button>
        </div>` : "";
    box.innerHTML = `
      <div class="pt-rec${chosen?.danger ? " is-risky" : ""}">
        <div class="pt-recn"><small>펫 물약 세팅</small>${tip(recHelp, "세팅 설명")}</div>
        <b class="pt-rec-pct">${shownPercent.toLocaleString("ko-KR")}%</b>
        <div class="pt-hpb" style="--p:${plan.percent}%${chosen?.danger ? `; --low:${chosen.percent}%` : ""}" aria-hidden="true"><i></i>${chosen?.danger ? "<s></s>" : ""}<u></u></div>
        ${chosen ? `<span class="pt-rec-keep">${name} <b>${formatCount(chosen.keep)}</b> 아래면 먹음${chosen.danger ? ` · <em class="is-risk">${formatCount(chosen.danger[0])}~${formatCount(chosen.danger[1])} 위험</em>` : ""}</span>` : ""}
        ${riskies.length ? `<span class="pt-rec-keep is-ask"><em class="is-risk">${question}</em></span>` : ""}${radio}
      </div>
      <div class="pt-opts" role="group" aria-label="${brave ? "더 싸게" : "안전하게"} 쓸 세팅">
        ${options.length ? options.map((option, index) => optionRow(option, index, chosenKey, name, shownPercent)).join("") : `<p class="pt-opt-note">${plan.percent}%에 딱 맞는 물약이 없어요. ${kind === "mp" ? `MP를 한 번에 ${formatCount(dangerFrom)} 넘게 쓰지 않는다면` : `한 번에 ${formatCount(dangerFrom)} 넘게 맞지 않는다면`} 왼쪽 버튼을 눌러 보세요.</p>`}
      </div>`;
  }

  // 최소 회복 선택 막대(2026-11-29 사용자 요청): 고른 버튼 뒤의 알약이 예전 자리에서 미끄러져 온다
  let thumbAt = null;
  function slideThumb(box) {
    const thumb = box.querySelector(".pt-mkthumb");
    const on = box.querySelector('[aria-checked="true"]');
    if (!on) {
      thumb.classList.add("is-off");
      return;
    }
    const next = { x: on.offsetLeft, w: on.offsetWidth };
    if (thumbAt && !reducedMotion()) {
      thumb.style.transition = "none";
      thumb.style.transform = `translateX(${thumbAt.x}px)`;
      thumb.style.width = `${thumbAt.w}px`;
      void thumb.offsetWidth;
      thumb.style.transition = "";
    }
    thumb.style.transform = `translateX(${next.x}px)`;
    thumb.style.width = `${next.w}px`;
    thumbAt = next;
    // 좁은 화면에서 가로로 밀리면 고른 칸이 보이게
    if (box.scrollWidth > box.clientWidth) box.scrollLeft = Math.max(0, next.x - (box.clientWidth - next.w) / 2);
  }
  const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ── 순위·거래소 칸 ──────────────────────────────────────
  function paint({ animate = false } = {}) {
    const m = max();
    const tab = TABS.find((item) => item.id === state.tab);
    page.dataset.tone = state.tab;
    for (const item of TABS) {
      const count = rankPotions(POTIONS, { tab: item.id, useMyo: state.useMyo, alchemist: state.alchemist, max: m, markets }).rows.length;
      root.querySelector(`[data-tab-count="${item.id}"]`).textContent = String(count);
    }
    root.querySelectorAll("[data-tab]").forEach((button) => {
      const on = button.dataset.tab === state.tab;
      button.setAttribute("aria-selected", String(on));
      button.tabIndex = on ? 0 : -1;
    });
    root.querySelector("[data-myo]").setAttribute("aria-checked", String(state.useMyo));
    root.querySelector("[data-myo-thumb]").textContent = state.useMyo ? "ON" : "OFF";
    alchemistOn = state.alchemist;
    root.querySelectorAll("[data-alchemist]").forEach((el) => el.setAttribute("aria-checked", String(state.alchemist)));
    root.querySelectorAll("[data-alchemist-thumb]").forEach((el) => { el.textContent = state.alchemist ? "ON" : "OFF"; });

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
    const custom = root.querySelector("[data-min-custom]");
    const isCustom = !steps.includes(minNow);
    root.querySelector("[data-min-custom-box]").classList.toggle("is-on", isCustom);
    if (document.activeElement !== custom) {
      custom.value = isCustom ? formatCount(minNow) : "";
      custom.classList.remove("is-invalid");
    }
    custom.setAttribute("aria-label", `최소 회복량 직접 적기(${state.tab === "both" ? "HP·MP 각각" : state.tab.toUpperCase()})`);
    root.querySelector("[data-min-custom-unit]").textContent = state.tab === "both" ? "씩 이상" : "이상";
    root.querySelector("[data-min-sub]").title = state.tab === "both" ? "한 개에 HP·MP를 각각 이만큼 이상 채우는 것만" : `한 개에 ${state.tab.toUpperCase()}를 이만큼 이상 채우는 것만`;
    const chipBox = root.querySelector("[data-min-chips]");
    chipBox.innerHTML = '<i class="pt-mkthumb" aria-hidden="true"></i>' + steps
      .map((value, index) => {
        const count = rankPotions(POTIONS, { tab: state.tab, useMyo: state.useMyo, alchemist: state.alchemist, max: m, minRecover: value, markets }).rows.length;
        const on = value === minNow;
        const plus = value && index === steps.length - 1 ? "+" : "";
        return `<button type="button" role="radio" class="pt-mk" data-min="${value}" aria-checked="${on}" tabindex="${on ? 0 : -1}"${count || on ? "" : " disabled"} style="--i:${index}" aria-label="${value ? `${formatCount(value)} 이상` : "전체보기"} ${count}개"><span>${stepLabel(value)}${plus}</span><em>${count}</em></button>`;
      })
      .join("");
    slideThumb(chipBox);

    const { rows, hidden } = rankPotions(POTIONS, { tab: state.tab, useMyo: state.useMyo, alchemist: state.alchemist, max: m, minRecover: minNow, markets });
    lastRows = rows;
    const marks = [state.useMyo && '<em class="pt-myo-mark">(묘묘)</em>', Object.keys(markets).length && '<em class="pt-market-mark">(거래소)</em>'].filter(Boolean);
    root.querySelector("[data-legend]").innerHTML = `<b>${escapeHtml(tab.hint)}</b> · 숫자가 작을수록 싸게 채워요${marks.length ? ` · ${marks.join("·")} = 그곳이 더 쌈` : ""}`;

    const podiumBox = root.querySelector("[data-podium]");
    podiumBox.innerHTML = rows.length
      ? rows.slice(0, podiumSize()).map((row, index) => loot(row, index, state.tab, marketField(row.potion, row.source === "market"))).join("")
      : `<section class="pt-panel pt-empty"><b>조건에 맞는 물약이 없어요</b><span>최소 회복량을 낮추거나 펫 물약 세팅에서 최대 HP·MP를 적어 보세요.</span>${minNow ? '<button type="button" class="pt-b3" data-min-reset>전체보기</button>' : ""}</section>`;
    podiumBox.classList.toggle("is-animate", animate);

    const rest = rows.slice(podiumSize());
    root.querySelector("[data-rest-title]").textContent = `${podiumSize() + 1}위부터`;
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
    writeJson(STORE_KEY, { v: 3, boss: state.boss, tab: state.tab, useMyo: state.useMyo, alchemist: state.alchemist, maxHp: state.maxHp, maxMp: state.maxMp, min: state.min, planKind: state.planKind, target: state.target, pick: state.pick, brave: state.brave });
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
    const braveButton = event.target.closest("[data-brave]");
    if (braveButton) {
      const value = braveButton.dataset.brave === "1";
      if (value !== state.brave[state.planKind]) {
        state.brave[state.planKind] = value;
        sfx(value ? "tick" : "check");
        paint();
      }
      root.querySelector(`[data-brave="${value ? 1 : 0}"]`)?.focus();
      return;
    }
    const pickButton = event.target.closest("[data-pick]");
    if (pickButton) {
      const key = pickButton.dataset.pick;
      if (key !== state.pick[state.planKind]) {
        state.pick[state.planKind] = key;
        sfx(pickButton.classList.contains("is-risky") ? "tick" : "check");
        paint();
      }
      root.querySelector(`[data-pick="${CSS.escape(key)}"]`)?.focus();
      return;
    }
    const preset = event.target.closest("[data-preset]");
    if (preset) {
      // 고른 보스를 다시 누르면 풀고 목표를 비운다
      const index = Number(preset.dataset.preset);
      const off = preset.getAttribute("aria-pressed") === "true";
      state.boss = off ? null : index;
      state.target.hp = off ? null : BOSS_PRESETS[index].value;
      root.querySelector("[data-target]").value = state.target.hp ?? "";
      sfx(off ? "uncheck" : "check");
      paint();
      root.querySelector(`[data-preset="${index}"]`)?.focus();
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
    if (event.target.closest("[data-alchemist]")) {
      state.alchemist = !state.alchemist;
      sfx(state.alchemist ? "check" : "uncheck");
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
    // 카드 어디를 눌러도 자세히 창(카드 안 거래소 칸·기록 버튼은 제외)
    const open = event.target.closest("[data-detail]");
    if (open && !event.target.closest(".pt-gf")) {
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
    // 더 싸게/안전하게 라디오: 좌우·위아래 화살표로 바꾸기
    if (event.target.closest("[data-brave]") && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
      root.querySelector(`[data-brave="${event.target.closest("[data-brave]").dataset.brave === "1" ? 0 : 1}"]`)?.click();
      event.preventDefault();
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

  // ── 물약 그림 말풍선: 마우스를 대면 회복량·가격·파는 곳 ──────────────
  // 카드가 hover 때 transform 되어 fixed 가 카드 기준이 되므로 body 에 하나만 두고 그림 위치에 띄운다.
  function hoverHtml(potion) {
    const lines = [];
    if (potion.price) lines.push(`<li>${npcFace(potion.npc, potion.map)}<span><b>${escapeHtml(potion.npc)}</b><small>${escapeHtml(potion.map)}</small></span><em>${coin}${formatCount(potion.price)}</em></li>`);
    if (potion.myo != null) lines.push(`<li>${npcFace(MYO_SHOP.npc, MYO_SHOP.map)}<span><b>${MYO_SHOP.npc}</b><small>${MYO_SHOP.map}</small></span><em>${coin}${formatCount(potion.myo)}</em></li>`);
    const market = markets[potion.id];
    if (market || potion.market) lines.push(`<li><span class="pt-ph-mk" aria-hidden="true"></span><span><b>거래소</b><small>${market ? "적어 둔 가격" : "가격을 적으면 순위에 들어가요"}</small></span><em>${market ? `${coin}${formatCount(market)}` : "-"}</em></li>`);
    return `<b class="pt-ph-name">${escapeHtml(potion.name)}</b><span class="pt-ph-rec">${escapeHtml(recoverDesc(potion))}</span><ul>${lines.join("")}</ul>`;
  }
  let hoverBox = null;
  let hoverImg = null;
  function hideHover() {
    hoverImg = null;
    hoverBox?.classList.remove("is-on");
  }
  function showHover(img) {
    const potion = potionById.get(Number(img.dataset.ptip));
    if (!potion) return;
    if (!hoverBox?.isConnected) {
      hoverBox = document.querySelector("body > .pt-phover") ?? Object.assign(document.createElement("div"), { className: "pt-phover" });
      hoverBox.setAttribute("aria-hidden", "true");
      document.body.append(hoverBox);
    }
    hoverImg = img;
    hoverBox.innerHTML = hoverHtml(potion);
    hoverBox.classList.remove("is-below");
    const rect = img.getBoundingClientRect();
    const box = hoverBox.getBoundingClientRect();
    const left = Math.min(Math.max(8, rect.left + rect.width / 2 - box.width / 2), innerWidth - box.width - 8);
    let top = rect.top - box.height - 10;
    if (top < 8) {
      top = rect.bottom + 10;
      hoverBox.classList.add("is-below");
    }
    hoverBox.style.left = `${Math.round(left)}px`;
    hoverBox.style.top = `${Math.round(top)}px`;
    hoverBox.style.setProperty("--ax", `${Math.round(rect.left + rect.width / 2 - left)}px`);
    hoverBox.classList.add("is-on");
  }
  root.addEventListener("pointerover", (event) => {
    if (event.pointerType !== "mouse") return;
    const img = event.target.closest?.("[data-ptip]");
    if (img && img !== hoverImg) showHover(img);
  });
  root.addEventListener("pointerout", (event) => {
    const img = event.target.closest?.("[data-ptip]");
    if (img && !img.contains(event.relatedTarget)) hideHover();
  });
  // 스크롤·다시 그리기·다른 화면으로 가면 닫는다
  addEventListener("scroll", hideHover, { passive: true, capture: true });
  root.addEventListener("click", hideHover, true);
  const hoverWatch = new MutationObserver(() => {
    if (hoverImg && !hoverImg.isConnected) hideHover();
    if (root.isConnected) return;
    // 다른 화면으로 가면 정리
    hideHover();
    hoverWatch.disconnect();
    removeEventListener("scroll", hideHover, { capture: true });
  });
  hoverWatch.observe(document.body, { childList: true, subtree: true });

  // NPC 그림을 못 받으면 첫 글자로(error 는 버블링하지 않아 잡는 단계에서 받는다)
  root.addEventListener("error", (event) => {
    const img = event.target;
    // 보스 그림을 게임 그림 서버에서 못 받으면 사이트 그림으로(한 번만)
    if (img instanceof HTMLImageElement && img.dataset.fallback) {
      img.src = img.dataset.fallback;
      img.classList.toggle("is-flip", img.hasAttribute("data-fallback-flip"));
      delete img.dataset.fallback;
      return;
    }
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
    const customMin = event.target.closest("[data-min-custom]");
    if (customMin) {
      // 직접 적은 최소 회복량: 비우면 전체, 잘못된 값은 빨갛게만 하고 거르지 않는다
      const raw = customMin.value.trim();
      const value = raw ? readMax(raw) : 0;
      const ok = value === 0 || isCustomMin(value);
      customMin.classList.toggle("is-invalid", !ok);
      if (!ok) return;
      state.min[state.tab] = value;
      state.listAll = false;
      paint();
      return;
    }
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
