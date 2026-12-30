import { showGuestPreview } from "../guest-preview.js";
import { bosses, bossTimeParts, formatStamp, readBossTime } from "../boss-cooldown.js";
import { attachFaceUrls, faceMarkup, missingFaceColumn } from "../character-face.js";
import { translateDbError } from "../db-error.js";
import { BURST_COLORS, burstAt, celebrate, enterBoss, sfx } from "../effects.js";
import { compareName, escapeHtml, formatCount } from "../format.js";
import { DOJO_DAILY_GOAL, DOJO_RESET_POINTS, accountTaken, homeworkJobBlocked, homeworkLevelAllowed, RAIDS, RESET_KINDS, availableDay, periodMs, availableLabel, availableTime, clockRemain, dojoProgress, homeworkState, nextMidnight, resetDojoTotal, seasonalHomework, shortRemain, ticketLeft } from "../homework-calc.js";
import { asBig } from "../hunt-calc.js";
import { jobRecord, maxLevelOf } from "../job-label.js";
import { levelExpSeed } from "../level-exp-seed.js";
import { MONSTER_PARK, parkRun, percentOf } from "../monster-park-calc.js";
import { loadParkSettings } from "../monster-park-settings.js";
import { loadMainCharacter, paintProfileButton } from "../profile.js";
import { getSupabase } from "../supabase-client.js";
import { moveKey, orderTasks, reorderSubset } from "../homework-order.js";
import { ALARM_LEADS, alarmLines, alarmWanted, characterAlarmOn, dueAlarms, newAlarmWatch, readAlarm, taskAlarmOn, toggleCharacterAlarm, toggleTaskAlarm, writeAlarm } from "../homework-alarm.js";
import { notify } from "../toast.js";

// 숙제 체크리스트: 위는 초기화 시계 3개, 아래는 숙제마다 카드 하나(그 숙제를 할 수 있는 캐릭터만).
// 보스 3종은 캐릭터 표의 …_enabled(할 캐릭터)·…_at(도전 시각)을 그대로 쓴다. 예전에 캐릭터 관리에 있던
// 보스 도전 기록·시각 직접 지정·취소·보스 켜기·"도전 가능만"을 이 화면으로 옮겼다(2026-10-11 사용자 요청).
// 무릉도장과 직접 추가한 숙제는 homework_checks 에 끝낸 시각을 남긴다(sql/030).
// 숙제마다 "+"로 표시할 캐릭터를 고른다: 보스는 …_enabled, 그 밖은 homework_members(sql/031). 숙제 카드 숨기기는 homework_prefs.

const BOSS_ART = { "monster-park": "img/monster-park.png", pianus: "img/pianus.png", papulatus: "img/papulatus.png", rift: "img/rift.png", zakum: "img/zakum.png", horntail: "img/horntail.png", pinkbean: "img/pinkbean.png", "wedding-pq": "img/wedding-pq.png", "crimson-pq": "img/crimson-pq.png", "malaysia-pq": "img/malaysia-pq.png" };
const BOSS_KIND = { papulatus: "after24h", rift: "after24h", pianus: "after7d" };
// 조각 = 마법 구슬 "띠링~"(2026-10-21 사용자 선택), 피아누스 비늘 = 보석
const DONE_SOUND = { rift: "orb", pianus: "gem" };
const BOSS_ORDER = ["papulatus", "rift", "pianus"];
const BOSS_BURST = {
  papulatus: ["#ffb703", "#ffd000", "#ff8a1f", "#ffffff"],
  rift: ["#7ecbff", "#3aa0ff", "#67e8f9", "#ffffff"],
  pianus: ["#ff5a5a", "#e10600", "#fecaca", "#ffffff"],
};
const PARK_KEYS = ["monster-park", "monster-park-2"]; // 몬스터파크 1회·2회 칸(RAIDS)
const PARK_CURVE = new Map(levelExpSeed.map(([level, exp]) => [level, asBig(exp)]));
const BASE_COLUMNS = "id, name, level, exp, job, account_id, accounts(name), jobs(name, color, color_dark), pianus_enabled, pianus_at, papulatus_enabled, papulatus_at, rift_enabled, rift_at";
const TABS = [
  { id: "all", label: "전체" },
  { id: "daily", label: "매일 00시" },
  { id: "seasonal", label: "🎉 이벤트" },
  { id: "after6h", label: "6시간" },
  { id: "after24h", label: "24시간" },
  { id: "after7d", label: "7일" },
];
const HOUR_MS = 3_600_000;
const READY_ONLY_KEY = "maple-note-homework-ready-only";
const SOON_KEY = "maple-note-homework-soon";
// 노말·카오스가 있는 숙제표의 정렬 기준 모드(숙제 key → 모드 key). 이 기기에만 기억한다.
const SORT_MODE_KEY = "maple-note-homework-sort-mode";
// 접은 숙제표(숙제 key → true 접음 / false 펼침). 사용자가 접은 숙제표만 접는다(2026-12-18 사용자 요청: 모두 끝내도 자동으로 접지 않음). 이 기기에만 기억한다.
const FOLD_KEY = "maple-note-homework-fold";
// 숙제표 순서(2026-12-18): 계정(homework_prefs.task_order, sql/121)에 저장하고, 이 기기에도 같이 둔다(121 실행 전·저장 실패 대비).
const ORDER_KEY = "maple-note-homework-order";

function readLocalOrder() {
  try {
    const value = JSON.parse(localStorage.getItem(ORDER_KEY) || "[]");
    return Array.isArray(value) ? value.map(String) : [];
  } catch {
    return [];
  }
}

function writeLocalOrder(value) {
  try {
    localStorage.setItem(ORDER_KEY, JSON.stringify(value));
  } catch {
    // 기억하지 못해도 이번에는 적용한다.
  }
}

function tableMissing(error, pattern = /homework_(tasks|checks)/i) {
  const raw = `${error?.message || ""} ${error?.details || ""} ${error?.code || ""}`;
  return pattern.test(raw) && /does not exist|schema cache|could not find|42P01|PGRST205/i.test(raw);
}

function readFlag(key) {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function readSortModes() {
  try {
    const value = JSON.parse(localStorage.getItem(SORT_MODE_KEY) || "{}");
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

function readFolds() {
  try {
    const value = JSON.parse(localStorage.getItem(FOLD_KEY) || "{}");
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

function writeFolds(value) {
  try {
    localStorage.setItem(FOLD_KEY, JSON.stringify(value));
  } catch {
    // 기억하지 못해도 이번에는 적용한다.
  }
}

function writeSortModes(value) {
  try {
    localStorage.setItem(SORT_MODE_KEY, JSON.stringify(value));
  } catch {
    // 기억하지 못해도 이번에는 적용한다.
  }
}

function writeFlag(key, on) {
  try {
    localStorage.setItem(key, on ? "1" : "0");
  } catch {
    // 기억하지 못해도 이번에는 적용한다.
  }
}

// 10.9 01:47 처럼 짧게(전체 시각은 title 로)
function shortStamp(value) {
  const date = new Date(value);
  const two = (part) => String(part).padStart(2, "0");
  return `${date.getMonth() + 1}.${date.getDate()} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

function sameDay(left, right) {
  return new Date(left).toDateString() === new Date(right).toDateString();
}

// 로그인 전에는 빈 표 대신 어떻게 쓰는지 보이는 예시 표를 둔다(누를 수 없음, 2026-12-30).
function guestSample() {
  const people = [["예시 전사", 82, "18:20 가능", "5:42 뒤", 0.76], ["예시 궁수", 71, "", "", 1], ["예시 도적", 64, "21:05 가능", "8:27 뒤", 0.64]];
  const tasks = [
    { name: "파풀라투스", sub: "보스 · 입장 후 24시간", img: BOSS_ART.papulatus, order: [0, 1, 2] },
    { name: "피아누스", sub: "보스 · 비늘 받은 뒤 7일", img: BOSS_ART.pianus, order: [1, 0], day: "1월 4일" },
    { name: "자쿰", sub: "보스 · 입장 후 24시간", img: BOSS_ART.zakum, order: [1, 2] },
  ];
  return tasks.map((task, index) => {
    const row = task.order.map((id) => people[id]);
    const done = row.filter((person) => person[2]).length;
    return `<section class="hw-card is-compact is-sample" style="--i:${index};--deg:${(done / row.length) * 360}deg;--card-w:${Math.max(290, row.length * 116 + 40)}px">
      <header class="hw-card-head">
        <span class="hw-card-icon"><img src="${escapeHtml(task.img)}" alt="" width="40" height="40" /></span>
        <span class="hw-card-title"><strong>${escapeHtml(task.name)} 숙제표</strong><small>${escapeHtml(task.sub)}</small></span>
        <span class="ym-badge">예시</span>
      </header>
      <div class="hw-tscroll"><div class="hw-table is-bare" style="--cols:${row.length}">
        <div class="hw-trow is-head">${row.map(([name, level, at, , part]) => `<div class="hw-person ${at ? "is-wait" : "is-ready"}" style="--deg:${part * 360}deg"><span class="hw-ring"><span class="hw-ring-face"><span class="char-face is-letter">${escapeHtml(name.slice(3, 4))}</span></span></span><strong>${escapeHtml(name)}</strong><small>Lv.${level}</small></div>`).join("")}</div>
        <div class="hw-trow">${row.map(([, , at, left]) => `<div class="hw-tcell"><span class="hw-cell${at ? " is-done" : ""}"><b>${at ? "✓" : ""}</b>${at ? `<small class="is-day">${task.day ?? "오늘"}</small><small class="is-at">${at}</small>` : `<small class="is-ready">지금 가능</small>`}</span><span class="hw-left">${at ? (task.day ? "5일 뒤" : left) : "기록 없음"}</span></div>`).join("")}</div>
      </div></div>
    </section>`;
  }).join("");
}

export async function render(root) {
  root.innerHTML = `
    <div class="hw-page">
      <header class="ym-page-head hw-head">
        <div><h1>숙제 체크리스트</h1><p>숙제마다 할 수 있는 캐릭터만 모았어요. 끝낸 칸은 초기화 시각이 지나면 저절로 다시 열려요.</p></div>
      </header>
      <div class="hw-clocks" data-clocks></div>
      <p class="hw-notice" data-notice hidden></p>
      <div class="hw-bar">
        <div class="hw-tabs" role="tablist" data-tabs></div>
        <label class="char-switch hw-ready">
          <input type="checkbox" data-ready-only />
          <span class="char-switch-track" aria-hidden="true"></span>
          <span>지금 가능만</span>
        </label>
        <label class="char-switch hw-ready">
          <input type="checkbox" data-soon-also />
          <span class="char-switch-track" aria-hidden="true"></span>
          <span>오늘·곧</span>
        </label>
        <span class="hw-total" data-total></span>
        <button type="button" class="hw-alarm-open" data-alarm-open aria-haspopup="dialog"></button>
        <button type="button" class="hw-add-open" data-add-open>+ 숙제 추가</button>
      </div>
      <aside class="hw-event-note ym-glass" data-seasonal-note hidden><span class="hw-event-chips" data-seasonal-chips></span><p>기간 한정 숙제예요. 완료 체크부터 타이머를 셉니다. 하루 1회 숙제는 한국 시간 자정에 다시 열려요. 게임의 초기화 시각과 수락/완료 기준은 아직 확인 중입니다. 황금사원은 골든 티켓을 받은 것을 체크하고, 재활용 티켓은 계정마다 하루 1회예요.</p></aside>
      <div class="hw-hidden" data-hidden-list hidden></div>
      <form class="hw-add" data-add-form hidden>
        <span class="hw-add-title">숙제 추가</span>
        <input name="name" maxlength="40" placeholder="예: 일일 퀘스트" autocomplete="off" aria-label="숙제 이름" />
        <select name="reset_kind" aria-label="초기화 방식">
          ${Object.values(RESET_KINDS).filter((kind) => !kind.builtInOnly).map((kind) => `<option value="${kind.id}">${kind.label}</option>`).join("")}
        </select>
        <button type="submit" class="hw-add-save">추가</button>
      </form>
      <p class="sr-only" aria-live="polite" data-order-live></p>
      <div class="hw-cards" data-cards><p class="hw-muted">불러오는 중입니다.</p></div>
      <dialog class="boss-time-dialog" data-time-dialog>
        <form data-time-form>
          <h2 data-time-title>끝낸 시각</h2>
          <p class="field-note">실제로 끝낸(도전한) 시각을 적으면 그 시각부터 대기 시간이 시작됩니다.</p>
          <div class="boss-time-fields">
            <label class="field"><span>년</span><input name="year" inputmode="numeric" autocomplete="off" required /></label>
            <label class="field"><span>월</span><input name="month" inputmode="numeric" autocomplete="off" required /></label>
            <label class="field"><span>일</span><input name="day" inputmode="numeric" autocomplete="off" required /></label>
            <label class="field"><span>시</span><input name="hour" inputmode="numeric" autocomplete="off" required /></label>
            <label class="field"><span>분</span><input name="minute" inputmode="numeric" autocomplete="off" required /></label>
          </div>
          <div class="button-row">
            <button class="primary-button" type="submit">기록</button>
            <button class="secondary-button" type="button" data-time-close>닫기</button>
          </div>
        </form>
      </dialog>
      <dialog class="hw-alarm-dialog" data-alarm-dialog aria-labelledby="hw-alarm-title"><div class="hw-alarm-box" data-alarm-box></div></dialog>
    </div>
  `;
  if (showGuestPreview(root, "로그인하고 숙제 기록하기")) {
    root.querySelector("[data-cards]").innerHTML = guestSample();
    return;
  }


  const cardsBox = root.querySelector("[data-cards]");
  const addForm = root.querySelector("[data-add-form]");
  const timeDialog = root.querySelector("[data-time-dialog]");
  const timeForm = root.querySelector("[data-time-form]");
  const readyToggle = root.querySelector("[data-ready-only]");
  const soonToggle = root.querySelector("[data-soon-also]");
  readyToggle.checked = readFlag(READY_ONLY_KEY);
  soonToggle.checked = readFlag(SOON_KEY);
  let sortModes = readSortModes();
  const folds = readFolds();

  let characters = [];
  let tasks = [];
  let checks = new Map(); // `${characterId}:${taskKey}` → checked_at
  let ready = true; // sql/030 실행 여부
  let membersReady = true; // sql/031 실행 여부
  let members = new Set(); // `${characterId}:${taskKey}` (무릉·직접 추가 숙제의 표시 캐릭터)
  let hiddenTasks = new Set();
  let dojoReady = true; // sql/033 실행 여부
  let dojoLog = new Map(); // characterId → [{ id, total, kind, recorded_at }] 무릉 통합 점수 기록
  // characterId → { id: 방금 남긴 기록 id, records: 그 전 무릉 화면 점수 [{ id, score }] } — 되돌리면 기록을 지우고 점수를 원래대로
  const dojoUndo = new Map();
  let recordRows = new Map(); // characterId → [{ id, score, updated_at }] 무릉 화면 기록(개인·팀)
  let userId = "";
  // 이벤트 보관함에서 ?tab=seasonal 로 바로 연다. 진행 중인 이벤트가 없으면 전체.
  const wantedTab = new URLSearchParams(location.search).get("tab");
  let tab = TABS.some((item) => item.id === wantedTab) && (wantedTab !== "seasonal" || seasonalHomework().length) ? wantedTab : "all";
  let loadId = 0;
  let painted = false;
  let seasonalCount = seasonalHomework().length;
  let nextSeasonalRefresh = Infinity;
  const managing = new Set(); // 표시할 캐릭터를 고르는 중인 숙제 카드
  const celebrated = new Set();
  // 방금 바꾼 기록을 되돌릴 때 쓸 예전 값: `${characterId}:${taskKey}` → { previous, generation }
  const undoSlots = new Map();
  const parkUndo = new Map(); // 몬파 체크로 더한 경험치 되돌리기: "캐릭터:칸" → { before, after }
  let undoEpoch = 0;
  let taskOrder = readLocalOrder(); // 숙제표 순서(숙제 key)
  let dragging = null; // 숙제표를 끄는 중
  let paintPending = false; // 끄는 동안 미룬 다시 그리기
  let alarm = readAlarm(); // 숙제 알림 설정(이 기기)
  const alarmWatch = newAlarmWatch();
  const alarmDialog = root.querySelector("[data-alarm-dialog]");

  // ── 데이터 ────────────────────────────────────────────────

  function accountLabel(character) {
    const account = character.accounts;
    const name = Array.isArray(account) ? account[0]?.name : account?.name;
    return name || "계정 없음";
  }

  function orderedCharacters() {
    return [...characters].sort((a, b) => compareName(accountLabel(a), accountLabel(b)) || (b.level ?? -1) - (a.level ?? -1) || a.name.localeCompare(b.name, "ko"));
  }

  function allTasks(now = Date.now()) {
    const builtIn = [
      ...BOSS_ORDER.map((key) => {
        const boss = bosses.find((item) => item.key === key);
        return { key, name: boss.label, kind: BOSS_KIND[key], boss, img: BOSS_ART[key], sub: key === "pianus" ? "보스 · 비늘 받은 뒤 7일" : "보스 · 입장 후 24시간" };
      }),
      ...RAIDS.map((raid) => ({
        key: raid.key,
        name: raid.name,
        kind: raid.kind,
        minLevel: raid.minLevel, maxLevel: raid.maxLevel, belowMaxLevel: raid.belowMaxLevel, blocksJob: raid.blocksJob,
        img: BOSS_ART[raid.key],
        sub: raid.sub ?? `${raid.type ?? "보스"} · 입장 후 ${RESET_KINDS[raid.kind].short}${raid.modes.length > 1 ? " · 노말·카오스 따로" : ""}`,
        note: raid.key === "monster-park" ? "체크하면 한 판 경험치가 캐릭터에 바로 반영돼요" : "",
        needsTable: true,
        modes: raid.modes,
      })),
      { key: "dojo", name: "무릉도장", kind: "daily", glyph: "武", img: "img/dojo-icon.png", hue: 25, sub: "매일 00시 초기화", needsTable: true },
    ];
    const custom = tasks.map((task) => ({ key: task.id, name: task.name, kind: task.reset_kind, glyph: [...task.name.trim()][0] || "숙", hue: 295, sub: `직접 추가 · ${RESET_KINDS[task.reset_kind]?.label ?? ""}`, custom: true, needsTable: true }));
    return [...seasonalHomework(now).map((task) => ({ ...task, seasonal: true, needsTable: true, note: task.kind === "dailyKst" ? "사이트 기준: KST 자정 · 게임 초기화 시각 확인 중" : "사이트 기준: 완료 체크부터 · 게임 수락/완료 기준 확인 중" })), ...builtIn, ...custom];
  }

  // 같은 계정의 캐릭터(계정이 없으면 자기 혼자). 황금사원 재활용 티켓처럼 계정마다 하루 1회인 칸에 쓴다.
  function accountMates(character) {
    if (!character.account_id) return [];
    return characters.filter((item) => item.id !== character.id && item.account_id === character.account_id);
  }

  function isEligible(task, character) {
    if (!homeworkLevelAllowed(task, character.level, character.job)) return false;
    // 직업 때문에 못 하는 숙제(크림슨 파퀘의 시그너스·배틀메이지)는 할 일·개수에서 뺀다. 표에는 "참여 불가"로 따로 보인다(blockedPeople).
    if (homeworkJobBlocked(task, character.job)) return false;
    if (task.boss) return Boolean(character[task.boss.columnEnabled]);
    // sql/031 실행 전에는 예전처럼 모든 캐릭터. 자쿰 노말·카오스처럼 모드는 보스(parent) 기준으로 고른다.
    return !membersReady || members.has(`${character.id}:${task.parent?.key ?? task.key}`);
  }

  // 체크 단위: 자쿰·혼테일·핑크빈은 모드마다(막아 둔 모드 제외), 그 밖은 숙제 그대로.
  function unitsOf(task) {
    if (!task.modes) return [task];
    return task.modes
      .filter((mode) => !mode.disabled)
      .map((mode) => ({ key: mode.key, name: task.modes.length > 1 ? `${task.name} ${mode.label}` : task.name, kind: task.kind, needsTable: true, parent: task, scope: mode.scope, seasonal: task.seasonal, ticketMs: task.ticketMs }));
  }

  function findUnit(key) {
    for (const task of allTasks()) for (const unit of unitsOf(task)) if (unit.key === key) return unit;
    return null;
  }

  // 사용자가 정한 순서(orderTasks). 숨긴 숙제도 자리를 지킨다.
  function orderedTasks(now = Date.now()) {
    return orderTasks(allTasks(now), taskOrder);
  }

  function visibleTasks(now = Date.now()) {
    return orderedTasks(now).filter((task) => !hiddenTasks.has(task.key));
  }

  function checkedAt(task, character) {
    if (task.boss) return character[task.boss.columnAt] ?? null;
    return checks.get(`${character.id}:${task.key}`) ?? null;
  }

  function stateOf(task, character, now) {
    // 모드가 있는 보스: 할 수 있는 모드가 하나라도 있으면 가능, 다 했으면 가장 먼저 열리는 시각까지 대기.
    if (task.modes) {
      const states = unitsOf(task).map((unit) => stateOf(unit, character, now));
      if (!states.length || states.some((item) => !item.done)) return { done: false, next: null };
      return { done: true, next: Math.min(...states.map((item) => item.next)) };
    }
    const state = homeworkState(task.kind, checkedAt(task, character), now);
    // 계정마다 하루 1회인 칸: 같은 계정 다른 캐릭터가 이번 주기에 받았으면 이 캐릭터도 끝난 것으로 보고 칸을 막는다.
    if (task.scope === "account" && !state.done) {
      const taken = accountTaken(task.kind, accountMates(character).map((mate) => ({ id: mate.id, checkedAt: checks.get(`${mate.id}:${task.key}`) ?? null })), now);
      if (taken) return { done: true, next: taken.next, sharedBy: characters.find((item) => item.id === taken.id) };
    }
    // 무릉은 오늘 3,500점을 채워도 끝낸 것으로 본다.
    if (task.key === "dojo" && !state.done && (dojoProgress(dojoLog.get(character.id), now).today ?? 0) >= DOJO_DAILY_GOAL) {
      return { done: true, next: nextMidnight(now), byPoints: true };
    }
    return state;
  }

  // "지금 가능만"·"오늘·곧"(예전 캐릭터 관리의 필터): 둘 다 끄면 모두, 켠 조건 중 하나라도 맞으면 보인다.
  function soonish(state, now) {
    return state.done && state.next != null && (state.next - now <= HOUR_MS || sameDay(now, state.next));
  }

  function columnShown(state, now) {
    const readyOnly = readyToggle.checked;
    const soonAlso = soonToggle.checked;
    if (!readyOnly && !soonAlso) return true;
    return (readyOnly && !state.done) || (soonAlso && soonish(state, now));
  }

  // ── 그리기 ────────────────────────────────────────────────

  function face(character) {
    const color = jobRecord(character)?.color;
    const tint = /^#[0-9a-fA-F]{6}$/.test(color || "") ? ` style="--tint:${color}"` : "";
    const inner = character.face_url ? faceMarkup(character.face_url) : `<span class="char-face is-letter">${escapeHtml([...String(character.name).trim()][0] || "?")}</span>`;
    return `<span class="hw-face"${tint}>${inner}</span>`;
  }

  function soonMark(state, now) {
    if (!state.done || !state.next) return "";
    if (state.next - now <= HOUR_MS) return `<em class="hw-soon">곧</em>`;
    if (sameDay(now, state.next)) return `<em class="hw-soon is-today">오늘</em>`;
    return "";
  }

  // 시안 숙제표 모양: 숙제마다 표 하나. 위 줄은 캐릭터(링 얼굴), 아래 줄은 그 숙제의 체크 칸.
  // 링은 끝낸 칸이 다시 열리기까지 지난 정도(다 차면 다시 가능).
  function periodOf(task) {
    return periodMs(task.kind);
  }

  function personHead(task, character, state, now, managingNow, blocked = false) {
    let deg = 360;
    let tone = "is-ready";
    if (managingNow) tone = "is-manage";
    else if (blocked) tone = "is-blocked";
    else if (state.done) {
      const left = state.next - now;
      deg = Math.max(0, Math.min(360, (1 - left / periodOf(task)) * 360));
      tone = "is-wait";
    }
    const color = jobRecord(character)?.color;
    const tint = /^#[0-9a-fA-F]{6}$/.test(color || "") ? `;--tint:${color}` : "";
    const inner = character.face_url ? faceMarkup(character.face_url) : `<span class="char-face is-letter">${escapeHtml([...String(character.name).trim()][0] || "?")}</span>`;
    return `<div class="hw-person ${tone}" style="--deg:${deg}deg${tint}" title="${escapeHtml(`${accountLabel(character)} · ${character.name}`)}">
      <span class="hw-ring"><span class="hw-ring-face">${inner}</span></span>
      <strong>${escapeHtml(character.name)}${managingNow ? "" : soonMark(state, now)}</strong>
      <small>${character.level ? `Lv.${escapeHtml(formatCount(character.level))}` : escapeHtml(accountLabel(character))}</small>
    </div>`;
  }

  function checkCell(task, character, state, now) {
    if (state.sharedBy) return sharedCell(task, character, state, now);
    const at = checkedAt(task, character);
    const key = `${character.id}:${task.key}`;
    const label = state.done
      ? `${character.name} · ${task.name} 끝냄${state.next ? ` · ${shortRemain(state.next - now)} 뒤 다시` : ""}`
      : `${character.name} · ${task.name} 하기${at ? ` · 마지막 ${formatStamp(at)}` : ""}`;
    const remain = state.done
      ? `<small class="is-day">${escapeHtml(task.kind === "dailyKst" ? "한국 시간" : availableDay(state.next, now))}</small><small class="is-at">${escapeHtml(task.kind === "dailyKst" ? "00:00" : availableTime(state.next))} 가능</small>`
      : `<small class="is-ready">지금 가능</small>`;
    const ticket = task.ticketMs && at ? ticketLeft(at, now, task.ticketMs) : 0;
    const below = task.ticketMs && at && (state.done || ticket > 0)
      ? ticket > 0
        ? `<span class="hw-left is-ticket" data-remain="${Date.parse(at) + task.ticketMs}" data-live-remain data-prefix="티켓 " title="받은 골든 티켓이 사라지기까지 남은 시간">티켓 ${clockRemain(ticket)}</span>`
        : `<span class="hw-left is-ticket is-gone" title="받은 뒤 12시간이 지나 티켓이 사라졌어요">티켓 만료</span>`
      : state.done
      ? `<span class="hw-left" data-remain="${state.next}"${task.seasonal ? " data-live-remain" : ""} title="다시 가능까지 남은 시간">${task.seasonal ? clockRemain(state.next - now) : shortRemain(state.next - now)}</span>`
      : `<span class="hw-left">${at ? `마지막 ${escapeHtml(shortStamp(at))}` : "기록 없음"}</span>`;
    const undo = undoSlots.has(key) ? `<button type="button" class="hw-tiny" data-undo="${escapeHtml(task.key)}" data-character="${character.id}">취소</button>` : "";
    return `<div class="hw-tcell">
      <button type="button" class="hw-cell${state.done ? " is-done" : ""}" data-check="${escapeHtml(task.key)}" data-character="${character.id}" aria-pressed="${state.done}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}"><b>${state.done ? "✓" : ""}</b>${remain}</button>
      ${below}
      <span class="hw-tcell-acts">
        <button type="button" class="hw-tiny is-icon" data-set-time="${escapeHtml(task.key)}" data-character="${character.id}" aria-label="${escapeHtml(`${character.name} ${task.name} 끝낸 시각 직접 적기`)}" title="끝낸 시각을 직접 적어요"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.25" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M10 6.2V10l2.6 1.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></button>${undo}
      </span>
    </div>`;
  }

  // 같은 계정의 다른 캐릭터가 이미 받은 칸(계정마다 하루 1회): 누를 수 없고 누가 받았는지만 보인다.
  function sharedCell(task, character, state, now) {
    const who = state.sharedBy?.name ?? "같은 계정";
    const label = `${character.name} · ${task.name}: 같은 계정의 ${who} 캐릭터가 오늘 받음 · ${shortRemain(state.next - now)} 뒤 다시`;
    return `<div class="hw-tcell is-off is-shared"><span class="hw-cell is-off is-shared" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}"><small class="is-who">${escapeHtml(who)}</small><small>받음</small></span><span class="hw-left">계정 1회</span></div>`;
  }

  // 직업 때문에 못 하는 칸: 누를 수 없고 "참여 불가"만 보인다.
  function blockedCell(task, character) {
    return `<div class="hw-tcell is-off is-blocked"><span class="hw-cell is-off" aria-label="${escapeHtml(`${character.name} · ${task.name} 참여 불가(직업 제한)`)}" title="이 직업은 참여할 수 없어요"><small>참여 불가</small></span><span class="hw-left">직업 제한</span></div>`;
  }

  function switchCell(task, character) {
    if (homeworkJobBlocked(task, character.job)) return blockedCell(task, character);
    const on = isEligible(task, character);
    return `<div class="hw-tcell is-switch"><label class="char-switch"><input type="checkbox" data-enable="${escapeHtml(task.key)}" data-character="${character.id}"${on ? " checked" : ""} /><span class="char-switch-track" aria-hidden="true"></span><span class="sr-only">${escapeHtml(`${character.name} ${task.name}에 표시`)}</span></label><small>${on ? "표시" : "숨김"}</small></div>`;
  }

  function dojoTodayCell(characterId, now) {
    const progress = dojoProgress(dojoLog.get(characterId), now);
    if (progress.total == null) {
      return `<div class="hw-tcell is-dojo"><span class="hw-dojo-num">기록 없음</span><span class="hw-dojo-bar"><i style="width:0"></i></span><span class="hw-left">점수 미입력</span></div>`;
    }
    const today = progress.today ?? 0;
    const ratio = Math.min(1, today / DOJO_DAILY_GOAL);
    return `<div class="hw-tcell is-dojo${today >= DOJO_DAILY_GOAL ? " is-full" : ""}" title="${progress.partial ? "오늘 처음 적은 점수는 어제 기록이 없어 빼고 셌어요" : "오늘 00시 전 마지막 기록부터 오른 점수"}">
      <span class="hw-dojo-num"><b>${formatCount(today)}</b>/${formatCount(DOJO_DAILY_GOAL)}</span>
      <span class="hw-dojo-bar"><i style="width:${ratio * 100}%"></i></span>
      <span class="hw-left">${today >= DOJO_DAILY_GOAL ? "오늘 완료" : progress.partial ? "어제 기록 없음" : `${formatCount(DOJO_DAILY_GOAL - today)}점 남음`}</span>
      ${today > 0 ? `<span class="hw-tcell-acts"><button type="button" class="hw-tiny" data-dojo-clear="${characterId}" title="오늘 쌓은 점수만 0으로 (통합 점수는 그대로)">오늘 초기화</button></span>` : ""}
    </div>`;
  }

  function dojoTotalCell(characterId, now) {
    const progress = dojoProgress(dojoLog.get(characterId), now);
    const total = progress.total ?? 0;
    const ratio = Math.min(1, total / DOJO_RESET_POINTS);
    const full = total >= DOJO_RESET_POINTS;
    const undo = dojoUndo.has(characterId) ? `<button type="button" class="hw-tiny" data-dojo-undo="${characterId}">취소</button>` : "";
    return `<div class="hw-tcell is-dojo${full ? " is-max" : ""}">
      <span class="hw-dojo-num"><b>${progress.total == null ? "-" : formatCount(total)}</b>/${formatCount(DOJO_RESET_POINTS)}</span>
      <span class="hw-dojo-bar is-total"><i style="width:${ratio * 100}%"></i></span>
      <span class="hw-dojo-add">
        <input data-dojo-input="${characterId}" inputmode="numeric" maxlength="8" placeholder="현재 점수" aria-label="현재 통합 점수" />
        <button type="button" class="hw-tiny is-add" data-dojo-add="${characterId}" aria-label="통합 점수 저장" title="지금 게임의 통합 점수로 저장">✓</button>
      </span>
      <span class="hw-tcell-acts"><button type="button" class="hw-tiny${full ? " is-hot" : ""}" data-dojo-reset="${characterId}" title="통합 점수에서 ${formatCount(DOJO_RESET_POINTS)}점을 빼요"${progress.total == null ? " disabled" : ""}>${formatCount(DOJO_RESET_POINTS)} 초기화</button>${undo}</span>
      ${progress.lastAt ? `<span class="hw-left">${escapeHtml(shortStamp(progress.lastAt))} 기록</span>` : ""}
    </div>`;
  }

  function taskCard(task, now, index) {
    const people = orderedCharacters().filter((character) => isEligible(task, character));
    const blocked = task.needsTable && !ready;
    // 표 칸 순서: 지금 가능한 캐릭터 먼저, 그다음 다시 가능까지 적게 남은 순. 같으면 계정·레벨 순(orderedCharacters, 안정 정렬).
    // 노말·카오스가 있으면 사용자가 고른 모드 하나로 줄을 세운다(기본 노말).
    const units = unitsOf(task);
    const sortUnit = units.length > 1 ? units.find((unit) => unit.key === sortModes[task.key]) ?? units[0] : null;
    const sortKey = (item) => {
      const state = sortUnit ? stateOf(sortUnit, item.character, now) : item.state;
      return state.done ? state.next ?? Infinity : -Infinity;
    };
    const states = people
      .map((character) => ({ character, state: stateOf(task, character, now) }))
      .sort((left, right) => sortKey(left) - sortKey(right) || 0);
    const readyCount = states.filter((item) => !item.state.done).length;
    const doneCount = states.length - readyCount;
    const isManaging = managing.has(task.key);
    // 고른 캐릭터인데 직업 때문에 못 하는 캐릭터는 맨 뒤에 "참여 불가" 칸으로(아예 안 보이면 지워진 줄 알 수 있어서, 2026-10-28 사용자 요청).
    const blockedPeople = orderedCharacters()
      .filter((character) => homeworkJobBlocked(task, character.job) && homeworkLevelAllowed(task, character.level, character.job) && (!membersReady || members.has(`${character.id}:${task.key}`)))
      .map((character) => ({ character, state: { done: false, next: null }, blocked: true }));
    const shown = [...states.filter((item) => columnShown(item.state, now)), ...blockedPeople];
    const cellOf = (unit, item) => (item.blocked ? blockedCell(unit, item.character) : checkCell(unit, item.character, stateOf(unit, item.character, now), now));
    const icon = task.img ? `<img src="${escapeHtml(task.img)}" alt="" width="40" height="40" />` : `<span class="hw-glyph" style="--hue:${task.hue}">${escapeHtml(task.glyph)}</span>`;
    const rowIcon = task.img ? `<img src="${escapeHtml(task.img)}" alt="" width="30" height="30" />` : `<span class="hw-glyph is-small" style="--hue:${task.hue}">${escapeHtml(task.glyph)}</span>`;
    const extraRows = (columns) => {
      if (task.key !== "dojo" || isManaging) return "";
      if (!dojoReady) return `<p class="hw-muted hw-dojo-note">무릉 통합 점수를 적으려면 Supabase에서 sql/033_dojo_score_log.sql을 실행해 주세요.</p>`;
      const ids = columns.map((column) => (column.character ?? column).id);
      return `<div class="hw-trow is-dojo"><div class="hw-tlabel"><span><strong>오늘 점수</strong><small>어제보다 ${formatCount(DOJO_DAILY_GOAL)}점이면 완료</small></span></div>${ids.map((id) => dojoTodayCell(id, now)).join("")}</div>
        <div class="hw-trow is-dojo"><div class="hw-tlabel"><span><strong>통합 점수</strong><small>게임에 보이는 점수 입력</small></span></div>${ids.map((id) => dojoTotalCell(id, now)).join("")}</div>`;
    };
    // 자쿰·혼테일·핑크빈: 모드(노말·카오스)마다 체크 줄 하나. 막아 둔 모드는 "준비 중" 칸.
    const modeRows = (columns) => task.modes
      .map((mode) => {
        const unit = unitsOf(task).find((item) => item.key === mode.key);
        const label = `<div class="hw-tlabel">${rowIcon}<span><strong>${escapeHtml(mode.label)}</strong><small>${mode.disabled ? "아직 없음" : mode.rule ? mode.rule : task.kind === "daily" || task.kind === "dailyKst" ? RESET_KINDS[task.kind].label : `${RESET_KINDS[task.kind].short} 뒤 다시`}</small></span></div>`;
        const cells = columns.map((item) => (unit
          ? cellOf(unit, item)
          : `<div class="hw-tcell is-off"><span class="hw-cell is-off" aria-label="${escapeHtml(`${task.name} ${mode.label} 준비 중`)}"><small>준비 중</small></span></div>`));
        return `<div class="hw-trow${unit ? "" : " is-off"}${mode.key.endsWith("-chaos") ? " is-chaos" : ""}">${label}${cells.join("")}</div>`;
      })
      .join("");
    // 무릉은 통합 점수로 완료를 판단하므로 체크 칸 줄을 두지 않는다(sql/033 전에는 예전처럼 체크 칸).
    const scoreOnly = task.key === "dojo" && dojoReady && !isManaging;
    // 줄이 하나뿐인 표(파풀·피아·핑크빈·파퀘·직접 추가 등, 캐릭터 고르기 중 포함)는 왼쪽 이름 칸을 두지 않는다.
    // 숙제 이름·초기화 방식은 카드 제목에 이미 있다. 노말·카오스, 무릉 점수처럼 줄이 여럿이면 이름 칸을 둔다.
    const bare = isManaging || (task.key !== "dojo" && !(task.modes && task.modes.length > 1));
    const label = (html) => (bare ? "" : html);
    const table = (columns, headCell, rowCell) => `<div class="hw-tscroll"><div class="hw-table${bare ? " is-bare" : ""}${columns.length === 1 ? (bare ? " is-one is-solo" : " is-one") : ""}" style="--cols:${columns.length}">
        <div class="hw-trow is-head">${label(`<div class="hw-tlabel is-corner"></div>`)}${columns.map(headCell).join("")}</div>
        ${scoreOnly ? "" : task.modes && !isManaging && !bare ? modeRows(columns) : bare && task.modes && !isManaging ? `<div class="hw-trow">${columns.map((item) => cellOf(unitsOf(task)[0], item)).join("")}</div>` : `<div class="hw-trow">${label(`<div class="hw-tlabel">${rowIcon}<span><strong>${escapeHtml(task.name)}</strong><small>${escapeHtml(RESET_KINDS[task.kind]?.label ?? "")}</small></span></div>`)}${columns.map(rowCell).join("")}</div>`}
        ${extraRows(columns)}
      </div></div>`;
    let body;
    if (blocked) body = `<p class="hw-muted">sql/030_homework.sql을 실행하면 쓸 수 있어요.</p>`;
    else if (!characters.length) body = `<p class="hw-muted">캐릭터를 추가하면 숙제표가 생겨요. <a href="/characters/">캐릭터 추가하러 가기</a></p>`;
    else if (isManaging) {
      body = `<p class="hw-muted hw-manage-note">이 숙제표에 보일 캐릭터를 켜고 끄세요.${task.boss ? " 레벨과 퀘스트를 맞춘 캐릭터만 켜 주세요." : ""} 다 고르면 ✓를 누르세요.</p>`
        + table(orderedCharacters().filter(character => homeworkLevelAllowed(task, character.level, character.job)), (character) => personHead(task, character, null, now, true), (character) => switchCell(task, character));
    } else if (!people.length && !blockedPeople.length) body = `<p class="hw-muted">이 숙제표에 보일 캐릭터가 없어요. 오른쪽 위 + 버튼으로 캐릭터를 넣어 주세요.</p>`;
    else if (shown.length === blockedPeople.length && people.length) {
      const soonest = states.reduce((best, item) => (item.state.next != null && (!best || item.state.next < best) ? item.state.next : best), null);
      body = readyCount === 0
        ? `<p class="hw-muted hw-all-done">✓ 모두 끝냈어요${soonest ? ` · 가장 빠른 칸은 ${escapeHtml(availableLabel(soonest, now))}(<span data-remain="${soonest}">${shortRemain(soonest - now)}</span> 뒤)` : ""}</p>`
        : `<p class="hw-muted">켜 둔 보기 조건(지금 가능만·오늘·곧)에 맞는 캐릭터가 없어요.</p>`;
    } else {
      body = table(shown, (item) => personHead(task, item.character, item.state, now, false, item.blocked), (item) => (item.blocked ? blockedCell(task, item.character) : checkCell(task, item.character, item.state, now)));
    }
    const ratio = states.length ? doneCount / states.length : 0;
    const full = states.length > 0 && readyCount === 0;
    // 접기: 캐릭터가 있는 숙제표만. 사용자가 접기 버튼으로 접은 것만 접는다(모두 끝내도 펼쳐 둔다).
    const foldable = !blocked && !isManaging && people.length > 0;
    const folded = foldable && folds[task.key] === true;
    if (folded) {
      const soonest = states.reduce((best, item) => (item.state.next != null && (!best || item.state.next < best) ? item.state.next : best), null);
      const readyFaces = states.filter((item) => !item.state.done).slice(0, 6).map((item) => `<span class="hw-fold-face" title="${escapeHtml(item.character.name)}">${face(item.character)}</span>`).join("");
      body = full
        ? `<p class="hw-fold-note is-done"><b>✓ 모두 끝냈어요</b>${soonest ? `<span>가장 빠른 칸 ${escapeHtml(availableLabel(soonest, now))} · <span data-remain="${soonest}">${shortRemain(soonest - now)}</span> 뒤</span>` : ""}</p>`
        : `<p class="hw-fold-note"><b>지금 가능 ${formatCount(readyCount)}명</b><span class="hw-fold-faces">${readyFaces}</span></p>`;
    }
    // 카드 폭은 캐릭터 칸 수에 맞춘다(2026-12-10 사용자 요청: 캐릭터가 적으면 카드를 옆으로 나란히 채워 스크롤을 줄임).
    const colCount = folded ? 0 : isManaging ? orderedCharacters().filter(character => homeworkLevelAllowed(task, character.level, character.job)).length : body.includes("hw-table") ? shown.length : 0;
    const cardWidth = Math.max(290, (bare ? 0 : 140) + colCount * 116 + 40);
    return `<section class="hw-card${task.seasonal ? " is-seasonal" : ""}${full ? " is-full" : ""}${colCount <= 3 || folded ? " is-compact" : ""}${folded ? " is-folded" : ""}${!isManaging && !blocked && characters.length && !people.length && !blockedPeople.length ? " is-empty" : ""}" data-task-card="${escapeHtml(task.key)}" style="--i:${Math.min(index, 8)};--deg:${ratio * 360}deg;--card-w:${cardWidth}px">
      <header class="hw-card-head">
        <button type="button" class="hw-grip" data-drag-handle="${escapeHtml(task.key)}" aria-label="${escapeHtml(task.name)} 숙제표 순서 바꾸기. 끌거나 화살표 키로 옮겨요" title="끌어서 순서 바꾸기"><svg viewBox="0 0 12 20" aria-hidden="true"><circle cx="3.5" cy="5" r="1.6"/><circle cx="8.5" cy="5" r="1.6"/><circle cx="3.5" cy="10" r="1.6"/><circle cx="8.5" cy="10" r="1.6"/><circle cx="3.5" cy="15" r="1.6"/><circle cx="8.5" cy="15" r="1.6"/></svg></button>
        <span class="hw-card-icon">${icon}</span>
        <span class="hw-card-title"><strong>${escapeHtml(task.name)} 숙제표</strong><small>${escapeHtml(task.sub)}</small>${task.note ? `<small class="hw-card-note${task.seasonal ? " is-rule" : ""}">${escapeHtml(task.note)}</small>` : ""}</span>
        ${task.key === "dojo" ? `<a class="hw-mini hw-link" href="/dojo/?log">자세한 기록</a>` : ""}
        ${sortUnit && !isManaging && people.length > 1
          ? `<span class="hw-sortby" role="group" aria-label="${escapeHtml(task.name)} 정렬 기준"><small>정렬</small>${task.modes
              .filter((mode) => !mode.disabled)
              .map((mode) => `<button type="button" class="hw-sortby-btn${mode.key === sortUnit.key ? " is-on" : ""}" data-sort-mode="${escapeHtml(task.key)}" data-mode="${escapeHtml(mode.key)}" aria-pressed="${mode.key === sortUnit.key}">${escapeHtml(mode.label)}</button>`)
              .join("")}</span>`
          : ""}
        <span class="hw-card-count" title="끝낸 캐릭터 / 표시한 캐릭터"><span class="hw-mini-ring"></span><b>${doneCount}</b>/${states.length}</span>
        ${task.custom
          ? `<button type="button" class="hw-mini is-danger" data-delete-task="${task.key}">숙제 지우기</button>`
          : membersReady ? `<button type="button" class="hw-mini" data-hide-task="${escapeHtml(task.key)}">숨기기</button>` : ""}
        ${foldable ? `<button type="button" class="hw-fold" data-fold="${escapeHtml(task.key)}" aria-expanded="${!folded}" aria-label="${escapeHtml(task.name)} 숙제표 ${folded ? "펼치기" : "접기"}" title="${folded ? "펼치기" : "접기"}"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 8l4.5 4.5L14.5 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>` : ""}
        ${blocked || (!task.boss && !membersReady) ? "" : `<button type="button" class="hw-plus${isManaging ? " is-on" : ""}" data-manage="${escapeHtml(task.key)}" aria-pressed="${isManaging}" aria-label="${escapeHtml(task.name)} ${isManaging ? "캐릭터 고르기 끝내기" : "표시할 캐릭터 고르기"}" title="${isManaging ? "다 골랐어요" : "표시할 캐릭터 넣기·빼기"}">${isManaging ? "✓" : "+"}</button>`}
      </header>
      ${body}
    </section>`;
  }

  function paintTabs() {
    root.querySelector("[data-tabs]").innerHTML = TABS.filter((item) => item.id !== "seasonal" || seasonalHomework().length).map((item) => `<button type="button" class="hw-tab${tab === item.id ? " is-on" : ""}" role="tab" aria-selected="${tab === item.id}" data-tab="${item.id}">${item.label}</button>`).join("");
  }

  function paintCards() {
    // 끄는 중에는 다시 그리지 않는다(놓은 뒤에 그린다).
    if (dragging) {
      paintPending = true;
      return;
    }
    paintPending = false;
    // 표를 다시 만들어도 사용자가 보고 있던 가로·세로 위치를 유지한다.
    const positions = new Map([...cardsBox.querySelectorAll("[data-task-card]")].map((card) => [card.dataset.taskCard, card.querySelector(".hw-tscroll")?.scrollLeft ?? 0]));
    const ancestors = [];
    for (let node = cardsBox.parentElement; node; node = node.parentElement) ancestors.push([node, node.scrollTop]);
    const now = Date.now();
    paintTabs();
    const list = visibleTasks(now).filter((task) => tab === "all" || task.kind === tab || (tab === "daily" && task.kind === "dailyKst") || (tab === "seasonal" && task.seasonal));
    root.querySelector("[data-seasonal-note]").hidden = tab !== "seasonal";
    const events = new Map(seasonalHomework(now).map((task) => [task.event, task.endLabel]));
    root.querySelector("[data-seasonal-chips]").innerHTML = [...events].map(([name, end]) => `<span class="ym-chip">${escapeHtml(name)} · ${escapeHtml(end)} KST 종료</span>`).join("");
    root.querySelector("[data-clocks]").hidden = tab === "seasonal";
    paintHidden();
    let total = 0;
    let done = 0;
    nextSeasonalRefresh = Infinity;
    for (const task of list) {
      if (task.needsTable && !ready) continue;
      for (const character of characters) {
        if (!isEligible(task, character)) continue;
        for (const unit of unitsOf(task)) {
          total += 1;
          const state = stateOf(unit, character, now);
          if (state.done) {
            done += 1;
            if (task.seasonal) nextSeasonalRefresh = Math.min(nextSeasonalRefresh, state.next);
          }
        }
      }
    }
    root.querySelector("[data-total]").innerHTML = `전체 <strong>${done}</strong> / ${total}`;
    root.querySelector("[data-add-open]").disabled = !ready;
    cardsBox.innerHTML = list.length ? list.map((task, index) => taskCard(task, now, index)).join("") : `<p class="hw-muted">이 초기화 방식의 숙제가 없어요.</p>`;
    for (const card of cardsBox.querySelectorAll("[data-task-card]")) {
      const scroller = card.querySelector(".hw-tscroll");
      if (scroller) scroller.scrollLeft = positions.get(card.dataset.taskCard) ?? 0;
    }
    for (const [node, top] of ancestors) node.scrollTop = top;
    // 등장 연출은 처음 한 번만(다시 그릴 때 깜빡이지 않게).
    if (painted) root.querySelector(".hw-page").classList.add("is-settled");
    painted = true;
  }

  function paintHidden() {
    const box = root.querySelector("[data-hidden-list]");
    const hidden = allTasks().filter((task) => hiddenTasks.has(task.key));
    box.hidden = !hidden.length;
    box.innerHTML = hidden.length
      ? `<span>숨긴 숙제</span>${hidden.map((task) => `<button type="button" class="hw-mini" data-show-task="${escapeHtml(task.key)}">${escapeHtml(task.name)} 다시 보이기</button>`).join("")}`
      : "";
  }

  // ── 시계: 처음 한 번 틀을 만들고 매초 글자와 막대만 바꾼다 ─────────────

  function buildClocks() {
    root.querySelector("[data-clocks]").innerHTML = [
      ["day", "매일 00시 초기화까지"],
      ["boss", "다음 6·24시간 숙제"],
      ["week", "다음 7일 숙제"],
    ]
      .map(([tone, label], index) => `<div class="hw-clock is-${tone}" data-clock="${tone}" style="--i:${index}">
        <span>${label}</span>
        <strong data-clock-value>-</strong>
        <span class="hw-clock-who"><span class="hw-clock-face" data-clock-face hidden></span><small data-clock-sub></small></span>
        <i><b data-clock-bar></b></i>
      </div>`)
      .join("");
  }

  function setClock(tone, value, sub, ratio, character = null) {
    const box = root.querySelector(`[data-clock="${tone}"]`);
    if (!box) return;
    // 얼굴은 캐릭터가 바뀔 때만 다시 넣는다(매초 그리지 않게).
    const faceBox = box.querySelector("[data-clock-face]");
    const faceKey = character ? `${character.id}:${character.face_url || ""}` : "";
    if (faceBox.dataset.key !== faceKey) {
      faceBox.dataset.key = faceKey;
      faceBox.hidden = !character;
      faceBox.innerHTML = character ? face(character) : "";
    }
    const valueNode = box.querySelector("[data-clock-value]");
    const subNode = box.querySelector("[data-clock-sub]");
    if (valueNode.textContent !== value) valueNode.textContent = value;
    if (subNode.textContent !== sub) subNode.textContent = sub;
    box.querySelector("[data-clock-bar]").style.width = `${Math.max(0, Math.min(100, ratio * 100))}%`;
  }

  function paintClocks() {
    const now = Date.now();
    const soonest = (kinds) => {
      let best = null;
      let open = 0;
      for (const task of visibleTasks().filter((item) => kinds.includes(item.kind) && !(item.needsTable && !ready))) {
        for (const character of characters) {
          if (!isEligible(task, character)) continue;
          for (const unit of unitsOf(task)) {
            const state = stateOf(unit, character, now);
            if (!state.done) open += 1;
            else if (!best || state.next < best.next) best = { next: state.next, task: unit, character };
          }
        }
      }
      return { best, open };
    };
    const midnight = nextMidnight(now);
    setClock("day", clockRemain(midnight - now), "무릉도장 · 매일 숙제", (midnight - now) / 86_400_000);
    // 6시간(웨딩 파퀘)은 24시간 시계에 함께 센다. 막대는 그 숙제의 주기 기준.
    for (const [tone, kinds] of [["boss", ["after6h", "after24h"]], ["week", ["after7d"]]]) {
      const info = soonest(kinds);
      if (!info.best) setClock(tone, info.open ? "지금 가능" : "—", info.open ? `할 수 있는 캐릭터 ${info.open}` : "해당 숙제가 없어요", info.open ? 1 : 0);
      else setClock(tone, clockRemain(info.best.next - now), `${info.best.character.name} · ${info.best.task.name} · ${availableLabel(info.best.next, now)} 가능${info.open ? ` · 지금 가능 ${info.open}` : ""}`, (info.best.next - now) / periodMs(info.best.task.kind), info.best.character);
    }
  }

  // 남은 시간 글자만 고친다. 초기화 시각이 지난 칸이 있으면 카드를 다시 그린다.
  function refreshRemains(liveOnly = false) {
    const now = Date.now();
    let expired = false;
    for (const node of cardsBox.querySelectorAll(liveOnly ? "[data-live-remain]" : "[data-remain]")) {
      const next = Number(node.dataset.remain);
      if (!next) continue;
      if (next <= now) {
        expired = true;
        break;
      }
      const text = (node.dataset.prefix ?? "") + (node.hasAttribute("data-live-remain") ? clockRemain(next - now) : shortRemain(next - now));
      if (node.textContent !== text) node.textContent = text;
    }
    if (expired) paintCards();
  }

  // ── 숙제 알림(2026-12-18 사용자 요청) ─────────────────────
  // 이 화면을 켜 둔 동안 끝낸 칸이 다시 열리면 고른 방법으로 알린다. 숙제(카드)별·캐릭터별로 끌 수 있다.

  const ALARM_METHODS = [
    ["system", "브라우저 알림", "다른 창을 보고 있어도 화면 구석에 떠요"],
    ["sound", "소리", "효과음을 꺼 두어도 울려요"],
    ["toast", "화면 안내", "이 화면 아래에 안내가 떠요"],
  ];
  const BELL = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.6a4.6 4.6 0 0 0-4.6 4.6v2.6c0 .9-.35 1.8-1 2.45L3.6 13.1h12.8l-.8-.85a3.5 3.5 0 0 1-1-2.45V7.2A4.6 4.6 0 0 0 10 2.6Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M8 15.4a2 2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;

  function notificationState() {
    if (typeof window.Notification !== "function") return "unsupported";
    return Notification.permission; // granted · denied · default
  }

  function alarmTasks() {
    return visibleTasks()
      .filter((task) => !(task.needsTable && !ready))
      .map((task) => ({ task, people: orderedCharacters().filter((character) => isEligible(task, character)) }))
      .filter((item) => item.people.length);
  }

  function paintAlarmButton() {
    const button = root.querySelector("[data-alarm-open]");
    if (!button) return;
    const live = alarm.on && (alarm.system || alarm.sound || alarm.toast);
    button.classList.toggle("is-on", live);
    button.innerHTML = `${BELL}<span>${live ? "알림 켜짐" : "알림"}</span>${live ? `<i class="hw-alarm-dot" aria-hidden="true"></i>` : ""}`;
    button.setAttribute("aria-label", live ? "숙제 알림 켜짐 · 알림 설정 열기" : "숙제 알림 설정 열기");
  }

  function permissionNote() {
    const state = notificationState();
    if (state === "unsupported") return `<small class="hw-alarm-perm is-bad">이 브라우저는 브라우저 알림을 지원하지 않아요(아이폰은 홈 화면에 추가한 뒤에만). 소리·화면 안내는 쓸 수 있어요.</small>`;
    if (state === "denied") return `<small class="hw-alarm-perm is-bad">브라우저에서 이 사이트 알림을 막아 두었어요. 주소창 왼쪽 자물쇠 → 알림 → 허용으로 바꿔 주세요.</small>`;
    if (state === "default") return `<small class="hw-alarm-perm">브라우저 알림을 쓰면 켤 때 허용할지 물어봐요.</small>`;
    return `<small class="hw-alarm-perm is-ok">브라우저 알림 허용됨</small>`;
  }

  function alarmBody() {
    const methodsOff = !(alarm.system || alarm.sound || alarm.toast);
    const rows = alarmTasks().map(({ task, people }, index) => {
      const taskOn = taskAlarmOn(alarm, task.key);
      const icon = task.img ? `<img src="${escapeHtml(task.img)}" alt="" width="30" height="30" />` : `<span class="hw-glyph is-small" style="--hue:${task.hue}">${escapeHtml(task.glyph)}</span>`;
      const chips = people.map((character) => {
        const on = taskOn && characterAlarmOn(alarm, task.key, character.id);
        return `<button type="button" class="hw-alarm-char${on ? " is-on" : ""}" data-alarm-char="${escapeHtml(task.key)}" data-character="${character.id}" aria-pressed="${on}"${taskOn ? "" : " disabled"} title="${escapeHtml(`${character.name} ${task.name} 알림 ${on ? "끄기" : "켜기"}`)}">${face(character)}<span>${escapeHtml(character.name)}</span></button>`;
      }).join("");
      const count = taskOn ? people.filter((character) => characterAlarmOn(alarm, task.key, character.id)).length : 0;
      return `<div class="hw-alarm-row${taskOn ? "" : " is-off"}" style="--i:${Math.min(index, 10)}">
        <div class="hw-alarm-task"><span class="hw-alarm-icon">${icon}</span><span><strong>${escapeHtml(task.name)}</strong><small>${escapeHtml(RESET_KINDS[task.kind]?.label ?? "")} · ${count}/${people.length}명</small></span>
          <label class="char-switch"><input type="checkbox" data-alarm-task="${escapeHtml(task.key)}"${taskOn ? " checked" : ""} /><span class="char-switch-track" aria-hidden="true"></span><span class="sr-only">${escapeHtml(`${task.name} 알림`)}</span></label>
        </div>
        <div class="hw-alarm-chars">${chips}</div>
      </div>`;
    }).join("");
    return `<header class="hw-alarm-head">
        <span class="hw-alarm-bell${alarm.on ? " is-on" : ""}">${BELL}</span>
        <span><h2 id="hw-alarm-title">숙제 알림</h2><small>이 화면을 켜 둔 동안 숙제가 다시 열리면 알려 드려요</small></span>
        <button type="button" class="hw-alarm-x" data-alarm-close aria-label="닫기">×</button>
      </header>
      <label class="hw-alarm-master${alarm.on ? " is-on" : ""}">
        <span><strong>알림 ${alarm.on ? "켜짐" : "꺼짐"}</strong><small>${alarm.on ? "고른 숙제·캐릭터만 알려요" : "켜면 아래 설정대로 알려요"}</small></span>
        <span class="char-switch"><input type="checkbox" data-alarm-on${alarm.on ? " checked" : ""} /><span class="char-switch-track" aria-hidden="true"></span><span class="sr-only">숙제 알림 켜기</span></span>
      </label>
      <div class="hw-alarm-body${alarm.on ? "" : " is-dim"}">
        <section class="hw-alarm-sec"><h3>알림 방법</h3>
          <div class="hw-alarm-methods">${ALARM_METHODS.map(([key, label, note]) => `<button type="button" class="hw-alarm-method${alarm[key] ? " is-on" : ""}" data-alarm-method="${key}" aria-pressed="${alarm[key]}"${key === "system" && notificationState() === "unsupported" ? " disabled" : ""}><b>${alarm[key] ? "✓" : ""}</b><span><strong>${label}</strong><small>${note}</small></span></button>`).join("")}</div>
          ${methodsOff ? `<small class="hw-alarm-perm is-bad">방법을 하나 이상 골라 주세요.</small>` : alarm.system ? permissionNote() : ""}
        </section>
        <section class="hw-alarm-sec"><h3>언제 알릴까요</h3>
          <div class="hw-alarm-leads" role="radiogroup" aria-label="미리 알림">${ALARM_LEADS.map((lead) => `<button type="button" class="hw-alarm-lead${alarm.lead === lead ? " is-on" : ""}" role="radio" aria-checked="${alarm.lead === lead}" data-alarm-lead="${lead}">${lead ? `${lead}분 전` : "열릴 때"}</button>`).join("")}</div>
        </section>
        <section class="hw-alarm-sec"><h3>숙제·캐릭터 <small>끄고 싶은 숙제·캐릭터를 눌러 끄세요</small></h3>
          <div class="hw-alarm-list" data-alarm-list>${rows || `<p class="hw-muted">숙제표에 캐릭터를 넣으면 여기에서 고를 수 있어요.</p>`}</div>
        </section>
        <p class="hw-alarm-foot">설정은 이 기기에만 저장돼요. 다른 창을 보고 있으면 브라우저가 시계를 느리게 돌려 1분쯤 늦게 울릴 수 있어요. 새로 고친 뒤에는 화면을 한 번 눌러야 소리가 나요.</p>
      </div>
      <footer class="hw-alarm-actions"><button type="button" class="hw-alarm-test" data-alarm-test>테스트 알림</button><button type="button" class="hw-alarm-done" data-alarm-close>다 했어요</button></footer>`;
  }

  // 다시 그려도 목록 스크롤과 누른 자리(초점)를 유지한다.
  function paintAlarm(focus = null) {
    paintAlarmButton();
    if (!alarmDialog.open) return;
    const box = alarmDialog.querySelector("[data-alarm-box]");
    const top = box.querySelector("[data-alarm-list]")?.scrollTop ?? 0;
    const boxTop = box.scrollTop;
    box.innerHTML = alarmBody();
    const list = box.querySelector("[data-alarm-list]");
    if (list) list.scrollTop = top;
    box.scrollTop = boxTop;
    if (focus) box.querySelector(focus)?.focus({ preventScroll: true });
  }

  function saveAlarm(next, focus) {
    alarm = next;
    writeAlarm(alarm);
    paintAlarm(focus);
  }

  async function askPermission() {
    if (notificationState() !== "default") return;
    try {
      await Notification.requestPermission();
    } catch {
      // 묻지 못하는 브라우저면 그대로 둔다.
    }
    if (root.isConnected) paintAlarm();
  }

  let titleFlash = null;
  function flashTitle() {
    if (!document.hidden || titleFlash) return;
    titleFlash = document.title;
    document.title = `🔔 ${titleFlash}`;
    document.addEventListener("visibilitychange", function restore() {
      if (document.hidden) return;
      if (document.title === `🔔 ${titleFlash}`) document.title = titleFlash;
      titleFlash = null;
      document.removeEventListener("visibilitychange", restore);
    });
  }

  function ring(title, lines) {
    if (alarm.sound) sfx("alarm", 0, { force: true });
    if (alarm.toast) notify(`🔔 ${title} — ${lines.join(" / ")}`, "info");
    if (alarm.system && notificationState() === "granted") {
      try {
        const note = new Notification(title, { body: lines.join("\n"), icon: "./apple-touch-icon.png", lang: "ko" });
        note.onclick = () => {
          window.focus();
          note.close();
        };
      } catch {
        // 일부 모바일 브라우저는 화면에서 바로 알림을 만들 수 없다. 소리·화면 안내로 대신한다.
      }
    }
    flashTitle();
  }

  function scanAlarms() {
    if (!alarm.on) {
      // 다시 켜면 그때 열려 있는 칸부터 새로 센다(켜는 순간 한꺼번에 울리지 않게).
      alarmWatch.watched.clear();
      alarmWatch.seeded = false;
      return;
    }
    const now = Date.now();
    const cells = [];
    const info = new Map();
    for (const { task, people } of alarmTasks()) {
      for (const character of people) {
        if (!alarmWanted(alarm, task.key, character.id)) continue;
        for (const unit of unitsOf(task)) {
          const key = `${character.id}:${unit.key}`;
          const state = stateOf(unit, character, now);
          if (state.sharedBy) continue; // 같은 계정의 다른 캐릭터가 받은 칸은 받은 캐릭터 쪽에서만 알린다
          cells.push({ key, done: state.done, next: state.next });
          info.set(key, { task: unit.name, character: character.name });
        }
      }
    }
    const due = dueAlarms(cells, alarmWatch, now, alarm.lead * 60_000);
    if (!due.length) return;
    const early = due.filter((item) => item.early).map((item) => info.get(item.key));
    const open = due.filter((item) => !item.early).map((item) => info.get(item.key));
    if (open.length) ring("숙제를 다시 할 수 있어요", alarmLines(open));
    if (early.length) ring(`${alarm.lead}분 뒤 다시 할 수 있어요`, alarmLines(early));
  }

  // ── 불러오기 ──────────────────────────────────────────────

  async function load() {
    const current = ++loadId;
    const supabase = await getSupabase();
    let characterResult = await supabase.from("characters").select(`${BASE_COLUMNS}, face_path`);
    if (characterResult.error && missingFaceColumn(characterResult.error)) characterResult = await supabase.from("characters").select(BASE_COLUMNS);
    const [taskResult, checkResult, memberResult, prefResult, dojoResult, recordResult, auth] = await Promise.all([
      supabase.from("homework_tasks").select("id, name, reset_kind, sort_order, created_at").order("sort_order").order("created_at"),
      supabase.from("homework_checks").select("character_id, task_key, checked_at"),
      supabase.from("homework_members").select("character_id, task_key"),
      supabase.from("homework_prefs").select("*").maybeSingle(),
      supabase.from("dojo_score_log").select("id, character_id, total, kind, recorded_at").order("recorded_at"),
      supabase.from("dojo_records").select("id, character_id, score, updated_at"),
      supabase.auth.getUser(),
    ]);
    if (current !== loadId || !root.isConnected) return;
    if (characterResult.error) {
      notify(translateDbError(characterResult.error), "error");
      cardsBox.innerHTML = "";
      return;
    }
    const rows = characterResult.data ?? [];
    await attachFaceUrls(supabase, rows);
    if (current !== loadId || !root.isConnected) return;
    characters = rows;
    const missing = tableMissing(taskResult.error) || tableMissing(checkResult.error);
    ready = !missing;
    const notice = root.querySelector("[data-notice]");
    notice.hidden = ready;
    notice.textContent = ready ? "" : "무릉도장과 직접 추가한 숙제를 저장하려면 Supabase에서 sql/030_homework.sql을 실행해 주세요. 지금은 보스 숙제만 쓸 수 있어요.";
    if (!missing && (taskResult.error || checkResult.error)) notify(translateDbError(taskResult.error || checkResult.error), "error");
    tasks = taskResult.error ? [] : (taskResult.data ?? []);
    userId = auth?.data?.user?.id || "";
    const membersMissing = tableMissing(memberResult.error, /homework_members/i) || tableMissing(prefResult.error, /homework_prefs/i);
    membersReady = ready && !membersMissing;
    if (!membersMissing && (memberResult.error || prefResult.error)) notify(translateDbError(memberResult.error || prefResult.error), "error");
    members = new Set((memberResult.error ? [] : (memberResult.data ?? [])).map((row) => `${row.character_id}:${row.task_key}`));
    hiddenTasks = new Set(prefResult.error ? [] : (prefResult.data?.hidden_tasks ?? []));
    // 계정에 저장한 순서가 있으면 그 순서(다른 기기에서 바꾼 순서도 따라온다). 없으면 이 기기에 둔 순서.
    const savedOrder = prefResult.error ? null : prefResult.data?.task_order;
    if (Array.isArray(savedOrder) && savedOrder.length) {
      taskOrder = savedOrder.map(String);
      writeLocalOrder(taskOrder);
    }
    dojoReady = ready && !tableMissing(dojoResult.error, /dojo_score_log/i);
    if (dojoReady && dojoResult.error) notify(translateDbError(dojoResult.error), "error");
    dojoLog = new Map();
    for (const row of dojoResult.error ? [] : (dojoResult.data ?? [])) {
      if (!dojoLog.has(row.character_id)) dojoLog.set(row.character_id, []);
      dojoLog.get(row.character_id).push(row);
    }
    // 무릉 화면의 수련 점수(dojo_records.score)도 통합 점수다. 기록보다 나중에 저장됐고 값이 다르면 그 점수를 마지막 기록으로 본다
    // (기록 표가 생기기 전에 무릉 화면에서 저장한 점수까지 보이게).
    recordRows = new Map();
    for (const row of recordResult.error ? [] : (recordResult.data ?? [])) {
      if (!row.character_id) continue;
      if (!recordRows.has(row.character_id)) recordRows.set(row.character_id, []);
      recordRows.get(row.character_id).push({ id: row.id, score: row.score, updated_at: row.updated_at });
    }
    if (dojoReady) {
      const latestRecord = new Map();
      for (const row of recordResult.error ? [] : (recordResult.data ?? [])) {
        if (row.score == null || !row.character_id) continue;
        const prev = latestRecord.get(row.character_id);
        if (!prev || new Date(row.updated_at) > new Date(prev.updated_at)) latestRecord.set(row.character_id, row);
      }
      for (const [characterId, record] of latestRecord) {
        const list = dojoLog.get(characterId) ?? [];
        const last = list[list.length - 1];
        const newer = !last || new Date(record.updated_at) > new Date(last.recorded_at);
        if (newer && (!last || Number(last.total) !== Number(record.score))) {
          list.push({ id: `record-${characterId}`, character_id: characterId, total: Number(record.score), kind: "set", recorded_at: record.updated_at, fromRecord: true });
          dojoLog.set(characterId, list);
        }
      }
    }
    if (ready && membersMissing) {
      notice.hidden = false;
      notice.textContent = "숙제마다 표시할 캐릭터를 고르거나 숙제를 숨기려면 Supabase에서 sql/031_homework_members.sql을 실행해 주세요. 지금은 무릉도장·직접 추가한 숙제에 모든 캐릭터가 보여요.";
    }
    checks = new Map((checkResult.error ? [] : (checkResult.data ?? [])).map((row) => [`${row.character_id}:${row.task_key}`, row.checked_at]));
    paintCards();
    paintClocks();
  }

  // ── 기록 쓰기 ─────────────────────────────────────────────

  async function persist(task, character, value) {
    const supabase = await getSupabase();
    if (task.boss) return supabase.from("characters").update({ [task.boss.columnAt]: value }).eq("id", character.id);
    if (value == null) return supabase.from("homework_checks").delete().eq("character_id", character.id).eq("task_key", task.key);
    return supabase.from("homework_checks").upsert({ character_id: character.id, task_key: task.key, checked_at: value }, { onConflict: "character_id,task_key" });
  }

  function writeLocal(task, character, value) {
    if (task.boss) character[task.boss.columnAt] = value;
    else if (value == null) checks.delete(`${character.id}:${task.key}`);
    else checks.set(`${character.id}:${task.key}`, value);
  }

  /** 끝낸 시각을 value(ISO 또는 null)로 바꾼다. 실패하면 되돌린다. */
  async function commit(task, character, value, { undoable = true, target = null, parkExp = false } = {}) {
    if (value != null && !homeworkLevelAllowed(task, character.level, character.job)) { notify("입장 가능한 레벨이 아닙니다."); return; }
    if (value != null && homeworkJobBlocked(task, character.job)) { notify("이 직업은 참여할 수 없습니다."); return; }
    const key = `${character.id}:${task.key}`;
    const previous = checkedAt(task, character);
    const generation = ++undoEpoch;
    if (undoable) undoSlots.set(key, { previous, generation });
    writeLocal(task, character, value);
    paintCards();
    paintClocks();
    const now = Date.now();
    const doneNow = homeworkState(task.kind, value, now).done;
    if (doneNow) {
      // 받는 물건이 있는 숙제는 전용 소리(DONE_SOUND): 차원의 균열 조각 = 마법 구슬, 피아누스의 비늘 = 보석.
      sfx(DONE_SOUND[task.key] ?? "check");
      const cell = cardsBox.querySelector(`[data-check="${CSS.escape(task.key)}"][data-character="${character.id}"]`) ?? cardsBox.querySelector(`[data-task-card="${CSS.escape(task.key)}"]`) ?? target;
      burstAt(cell, task.boss ? BOSS_BURST[task.key] : BURST_COLORS.success, task.boss ? 26 : 18, task.boss ? 1.1 : 0.9);
    } else sfx("uncheck");
    const bossKey = task.key.split("-")[0];
    const entering = doneNow && target && ["pianus", "rift", "papulatus", "zakum", "horntail"].includes(bossKey);
    if (!entering && undoable && value != null) {
      notify(`${character.name} · ${task.name}: ${formatStamp(new Date(value))}에 끝낸 것으로 기록했습니다.`, "info", { label: "취소", onClick: () => undo(task.key, character.id) });
    }
    const { error } = await persist(task, character, value);
    if (!root.isConnected) return;
    if (error) {
      if (undoSlots.get(key)?.generation === generation) undoSlots.delete(key);
      writeLocal(task, character, previous);
      paintCards();
      paintClocks();
      notify(translateDbError(error), "error");
      return false;
    }
    // 몬스터파크: 직접 체크하면 한 판 경험치를 더하고, 기록을 지우면 이 화면에서 더한 경험치를 되돌린다.
    if (PARK_KEYS.includes(task.key)) {
      if (value != null && parkExp) await addParkRun(character, task.key);
      else if (value == null) await revertParkRun(character, task.key);
    }
    // 실제 클릭으로 입장한 보스만, DB 저장 성공 후 연출한다. 시각 수정·취소에는 띄우지 않는다.
    if (entering) {
      // 피아누스는 입장이 아니라 비늘을 받은 시각이라 "비늘을 받았습니다"로 띄우고, 소리는 체크할 때 낸 소리 하나만 둔다.
      // 연출 그림은 피아누스가 아니라 받은 비늘(숙제표 카드는 피아누스 그림 그대로, 2026-10-21 사용자 요청).
      if (bossKey === "pianus") enterBoss("피아누스의 비늘", character.name, "img/pianus-scale.png", bossKey, { verb: "비늘을 받았습니다", label: "BOSS REWARD", sound: null });
      // 차원의 균열 조각도 받은 것을 보여 주되, 입장 연출보다 조금 빨리 사라지게(2026-10-21 사용자 요청).
      else if (bossKey === "rift") enterBoss(task.name, character.name, BOSS_ART.rift, bossKey, { verb: "조각을 받았습니다", label: "REWARD", sound: null, duration: 1800 });
      else enterBoss(task.name, character.name, BOSS_ART[bossKey], bossKey);
    } else if (doneNow) cheerIfComplete(character);
    return true;
  }

  // ── 몬스터파크 경험치(2026-10-28 사용자 요청: 1회 체크 = 한 판, 2회 체크 = 한 판 더) ──

  function parkLevelText(level, exp, job) {
    if (level >= maxLevelOf(job)) return `Lv.${level}`;
    return `Lv.${level} ${percentOf(exp, PARK_CURVE.get(level))}%`;
  }

  async function saveLevel(character, level, exp) {
    const supabase = await getSupabase();
    const { error } = await supabase.from("characters").update({ level, exp: exp.toString() }).eq("id", character.id);
    if (!root.isConnected) return false;
    if (error) {
      notify(`경험치를 반영하지 못했어요. ${translateDbError(error)}`, "error");
      return false;
    }
    character.level = level;
    character.exp = exp.toString();
    loadMainCharacter(true).then(paintProfileButton);
    paintCards();
    return true;
  }

  async function addParkRun(character, key) {
    const { zoneExp, error } = await loadParkSettings();
    if (!root.isConnected) return;
    if (error) {
      notify("몬스터파크 기준 경험치를 불러오지 못해 경험치를 더하지 못했어요.", "error");
      return;
    }
    const level = Number(character.level);
    const exp = asBig(character.exp);
    const maxLevel = maxLevelOf(character.job);
    const run = parkRun({ level, exp, curve: PARK_CURVE, zoneExp, parkMax: Math.min(maxLevel, MONSTER_PARK.maxLevel), maxLevel });
    if (!run) return;
    if (!(await saveLevel(character, run.level, run.exp))) return;
    parkUndo.set(`${character.id}:${key}`, { before: { level, exp }, after: { level: run.level, exp: run.exp } });
    notify(`${character.name} 몬파 경험치 +${formatCount(run.gain)} → ${parkLevelText(run.level, run.exp, character.job)}`, "success");
    if (run.wasted > 0n) notify(`1레벨 제한으로 경험치 ${formatCount(run.wasted)}이 버려졌어요`, "info");
  }

  // 이 화면에서 더한 경험치만, 그 뒤로 레벨·경험치가 안 바뀌었을 때 되돌린다.
  async function revertParkRun(character, key) {
    const slot = parkUndo.get(`${character.id}:${key}`);
    if (!slot) return;
    parkUndo.delete(`${character.id}:${key}`);
    if (Number(character.level) !== slot.after.level || asBig(character.exp) !== slot.after.exp) {
      notify(`${character.name}의 레벨·경험치가 그 뒤로 바뀌어 몬파 경험치는 되돌리지 않았어요.`, "info");
      return;
    }
    if (await saveLevel(character, slot.before.level, slot.before.exp)) {
      notify(`${character.name} 몬파 경험치를 되돌렸어요 → ${parkLevelText(slot.before.level, slot.before.exp, character.job)}`, "info");
    }
  }

  async function undo(taskKey, characterId) {
    const task = findUnit(taskKey);
    const character = characters.find((item) => item.id === characterId);
    const slot = undoSlots.get(`${characterId}:${taskKey}`);
    if (!task || !character || !slot) return;
    undoSlots.delete(`${characterId}:${taskKey}`);
    await commit(task, character, slot.previous, { undoable: false });
    notify(`${character.name} · ${task.name}: ${slot.previous ? formatStamp(new Date(slot.previous)) : "기록 없음"}(으)로 되돌렸습니다.`, "info");
  }

  async function toggle(task, character, button) {
    const now = Date.now();
    const state = stateOf(task, character, now);
    if (!state.done) {
      // 몬파 2회를 1회보다 먼저 누르면 두 판 다 한 것으로 보고 1회도 체크한다(경험치도 두 판).
      const first = task.key === PARK_KEYS[1] ? findUnit(PARK_KEYS[0]) : null;
      if (first && !stateOf(first, character, now).done) {
        if (!(await commit(first, character, new Date(now).toISOString(), { target: button, parkExp: true }))) return;
      }
      await commit(task, character, new Date(now).toISOString(), { target: button, parkExp: true });
      return;
    }
    const key = `${character.id}:${task.key}`;
    if (undoSlots.has(key)) {
      await undo(task.key, character.id);
      return;
    }
    if (!window.confirm(`${character.name}의 ${task.name} 기록을 지울까요? 지우면 바로 다시 할 수 있는 상태가 돼요.`)) return;
    await commit(task, character, null, { undoable: false });
  }

  function cheerIfComplete(character) {
    const now = Date.now();
    const list = visibleTasks().filter((task) => isEligible(task, character) && !(task.needsTable && !ready));
    if (!list.length || list.some((task) => !stateOf(task, character, now).done)) return;
    const key = `${character.id}:${new Date(now).toDateString()}`;
    if (celebrated.has(key)) return;
    celebrated.add(key);
    setTimeout(() => {
      sfx("fanfare");
      celebrate(`${character.name} 완료!`, "지금 할 수 있는 숙제를 모두 끝냈어요");
    }, 220);
  }

  function openTime(task, character) {
    timeDialog.dataset.task = task.key;
    timeDialog.dataset.character = character.id;
    root.querySelector("[data-time-title]").textContent = `${character.name} · ${task.name}`;
    const parts = bossTimeParts(checkedAt(task, character) || Date.now());
    for (const name of ["year", "month", "day", "hour", "minute"]) timeForm.elements[name].value = parts[name];
    if (!timeDialog.open) timeDialog.showModal();
    timeForm.elements.year.focus();
    timeForm.elements.year.select();
  }

  async function setEnabled(task, character, input) {
    const on = input.checked;
    if (on && !homeworkLevelAllowed(task, character.level, character.job)) { input.checked = false; return; }
    const key = `${character.id}:${task.key}`;
    const write = (value) => {
      if (task.boss) character[task.boss.columnEnabled] = value;
      else if (value) members.add(key);
      else members.delete(key);
    };
    write(on);
    sfx(on ? "check" : "uncheck");
    const supabase = await getSupabase();
    const { error } = task.boss
      ? await supabase.from("characters").update({ [task.boss.columnEnabled]: on }).eq("id", character.id)
      : on
        ? await supabase.from("homework_members").upsert({ character_id: character.id, task_key: task.key }, { onConflict: "character_id,task_key" })
        : await supabase.from("homework_members").delete().eq("character_id", character.id).eq("task_key", task.key);
    if (!root.isConnected) return;
    if (error) {
      write(!on);
      input.checked = !on;
      notify(translateDbError(error), "error");
      return;
    }
    paintClocks();
    const note = input.closest(".hw-tcell")?.querySelector("small");
    if (note) note.textContent = on ? "표시" : "숨김";
    // 고르는 중에는 표를 다시 그리지 않고, 카드 머리 숫자만 맞춘다.
    const card = cardsBox.querySelector(`[data-task-card="${CSS.escape(task.key)}"] .hw-card-count`);
    if (card) {
      const people = characters.filter((item) => isEligible(task, item));
      const done = people.filter((item) => stateOf(task, item, Date.now()).done).length;
      card.innerHTML = `<span class="hw-mini-ring"></span><b>${done}</b>/${people.length}`;
    }
  }

  // ── 무릉 점수 ─────────────────────────────────────────────

  // 통합 점수 기록 한 줄을 남긴다. 성공하면 새 기록, 실패하면 null.
  async function logDojo(characterId, total, kind) {
    const supabase = await getSupabase();
    // 무릉 화면 수련 점수에서 읽어 온 기준(아직 기록 표에 없는 값)은 먼저 기록 표에 남긴다.
    // 그러지 않으면 새 점수로 수련 점수가 덮여서, 새로 고침하면 어제 기준이 사라진다.
    for (const entry of (dojoLog.get(characterId) ?? []).filter((item) => item.fromRecord)) {
      const saved = await supabase
        .from("dojo_score_log")
        .insert({ character_id: characterId, total: Number(entry.total), kind: "set", recorded_at: entry.recorded_at })
        .select("id")
        .single();
      if (!root.isConnected) return null;
      if (saved.error) {
        notify(translateDbError(saved.error), "error");
        return null;
      }
      entry.id = saved.data?.id ?? entry.id;
      entry.fromRecord = false;
    }
    const { data, error } = await supabase
      .from("dojo_score_log")
      .insert({ character_id: characterId, total, kind, recorded_at: new Date().toISOString() })
      .select("id, character_id, total, kind, recorded_at")
      .single();
    if (!root.isConnected) return null;
    if (error) {
      const needsClearSql = kind === "clear" && /kind_check|23514/i.test(`${error.message} ${error.code}`);
      notify(needsClearSql ? "오늘 초기화를 쓰려면 Supabase에서 sql/034_dojo_score_clear.sql을 실행해 주세요." : translateDbError(error), "error");
      return null;
    }
    const row = { character_id: characterId, total, kind, recorded_at: new Date().toISOString(), ...(data ?? {}), id: data?.id ?? `local-${Date.now()}` };
    if (!dojoLog.has(characterId)) dojoLog.set(characterId, []);
    dojoLog.get(characterId).push(row);
    dojoUndo.set(characterId, { id: row.id, records: [] });
    return row;
  }

  // 무릉 화면의 수련 점수(dojo_records.score)를 같은 값으로 맞춘다(그 캐릭터의 개인·팀 기록이 있으면).
  // 바꾸기 전 점수는 되돌리기 칸(dojoUndo)에 남긴다.
  async function syncRecordScore(characterId, total) {
    if (total == null) return;
    const rows = recordRows.get(characterId) ?? [];
    if (!rows.length) return;
    const before = rows.map((row) => ({ id: row.id, score: row.score }));
    const supabase = await getSupabase();
    const { error } = await supabase.from("dojo_records").update({ score: total }).eq("character_id", characterId);
    if (!root.isConnected) return;
    if (error) {
      notify(translateDbError(error), "error");
      return;
    }
    for (const row of rows) row.score = total;
    const slot = dojoUndo.get(characterId);
    if (slot) slot.records = before;
  }

  async function addPoints(characterId) {
    const input = cardsBox.querySelector(`[data-dojo-input="${characterId}"]`);
    const character = characters.find((item) => item.id === characterId);
    const text = String(input?.value ?? "").replaceAll(",", "").trim();
    if (!/^\d+$/.test(text)) {
      notify("게임에 보이는 현재 통합 점수를 숫자로 적어 주세요.", "error");
      input?.focus();
      return;
    }
    const total = Number(text);
    const now = Date.now();
    const before = dojoProgress(dojoLog.get(characterId), now);
    const button = cardsBox.querySelector(`[data-dojo-add="${characterId}"]`);
    if (button) button.disabled = true;
    const row = await logDojo(characterId, total, "set");
    if (button) button.disabled = false;
    if (!row || !character) return;
    await syncRecordScore(characterId, total);
    const after = dojoProgress(dojoLog.get(characterId), now);
    sfx("mid");
    paintCards();
    paintClocks();
    burstAt(cardsBox.querySelector(`[data-dojo-add="${characterId}"]`), ["#ffb08a", "#ffe28a", "#ffffff"], 16, 0.8);
    const todayText = after.partial && before.total == null ? "어제 기록이 없어 오늘 점수는 다음 기록부터 셉니다" : `오늘 ${formatCount(after.today ?? 0)}/${formatCount(DOJO_DAILY_GOAL)}점`;
    notify(`${character.name} 통합 점수 ${formatCount(total)}점 기록 · ${todayText}`, "info", { label: "취소", onClick: () => undoPoints(characterId) });
    // 오늘 3,500점을 넘긴 순간 무릉 숙제를 끝낸 것으로 기록한다.
    const dojo = allTasks().find((task) => task.key === "dojo");
    if ((before.today ?? 0) < DOJO_DAILY_GOAL && (after.today ?? 0) >= DOJO_DAILY_GOAL && dojo && !homeworkState("daily", checkedAt(dojo, character), now).done) {
      await commit(dojo, character, new Date(now).toISOString(), { undoable: false });
      sfx("fanfare");
      celebrate("무릉 완료!", `${character.name} · 오늘 ${formatCount(after.today)}점`);
    }
    if (total >= DOJO_RESET_POINTS && (before.total ?? 0) < DOJO_RESET_POINTS) {
      notify(`${character.name} 통합 점수가 ${formatCount(DOJO_RESET_POINTS)}점을 넘었어요. 원할 때 "${formatCount(DOJO_RESET_POINTS)} 초기화"를 눌러 주세요.`, "info");
    }
  }

  async function resetPoints(characterId) {
    const character = characters.find((item) => item.id === characterId);
    const total = dojoProgress(dojoLog.get(characterId), Date.now()).total;
    if (total == null) return;
    const after = resetDojoTotal(total);
    if (!window.confirm(`${character?.name ?? "이 캐릭터"}의 통합 점수에서 ${formatCount(DOJO_RESET_POINTS)}점을 뺄까요? ${formatCount(total)}점 → ${formatCount(after)}점`)) return;
    const row = await logDojo(characterId, after, "reset");
    if (!row) return;
    await syncRecordScore(characterId, after);
    sfx("uncheck");
    paintCards();
    paintClocks();
    notify(`통합 점수를 ${formatCount(after)}점으로 초기화했습니다.`, "info", { label: "취소", onClick: () => undoPoints(characterId) });
  }

  // 오늘 초기화: 오늘 쌓은 점수(3,500점 중)만 0으로 되돌린다. 통합 점수는 그대로이고, 그 뒤 오른 점수부터 다시 센다.
  // 점수로 끝낸 오늘 무릉 체크도 푼다.
  async function clearToday(characterId) {
    const character = characters.find((item) => item.id === characterId);
    const now = Date.now();
    const progress = dojoProgress(dojoLog.get(characterId), now);
    if (!character || progress.total == null || !(progress.today > 0)) return;
    if (!window.confirm(`${character.name}의 오늘 점수 ${formatCount(progress.today)}점을 0으로 초기화할까요? 통합 점수 ${formatCount(progress.total)}점은 그대로입니다.`)) return;
    const row = await logDojo(characterId, progress.total, "clear");
    if (!row) return;
    const dojo = allTasks().find((task) => task.key === "dojo");
    if (dojo && homeworkState("daily", checkedAt(dojo, character), now).done) await commit(dojo, character, null, { undoable: false });
    else {
      sfx("uncheck");
      paintCards();
      paintClocks();
    }
    notify(`${character.name} 오늘 점수를 0으로 초기화했습니다.`, "info", { label: "취소", onClick: () => undoPoints(characterId) });
  }

  async function undoPoints(characterId) {
    const slot = dojoUndo.get(characterId);
    if (!slot) return;
    const { id } = slot;
    dojoUndo.delete(characterId);
    const list = dojoLog.get(characterId) ?? [];
    const index = list.findIndex((row) => row.id === id);
    const removed = index >= 0 ? list.splice(index, 1)[0] : null;
    paintCards();
    paintClocks();
    sfx("tick");
    if (String(id).startsWith("local-")) return;
    const supabase = await getSupabase();
    const { error } = await supabase.from("dojo_score_log").delete().eq("id", id);
    if (!root.isConnected) return;
    if (error) {
      if (removed) list.splice(index, 0, removed);
      paintCards();
      notify(translateDbError(error), "error");
      return;
    }
    // 무릉 화면 점수도 바꾸기 전 값으로 되돌린다(다시 불러올 때 지운 점수가 돌아오지 않게).
    for (const before of slot.records) {
      const restored = await supabase.from("dojo_records").update({ score: before.score }).eq("id", before.id);
      if (!root.isConnected) return;
      if (restored.error) {
        notify(translateDbError(restored.error), "error");
        return;
      }
      const row = (recordRows.get(characterId) ?? []).find((item) => item.id === before.id);
      if (row) row.score = before.score;
    }
  }

  async function setHidden(taskKey, hide) {
    const previous = new Set(hiddenTasks);
    if (hide) hiddenTasks.add(taskKey);
    else hiddenTasks.delete(taskKey);
    managing.delete(taskKey);
    sfx(hide ? "uncheck" : "check");
    paintCards();
    paintClocks();
    const supabase = await getSupabase();
    const { error } = await supabase
      .from("homework_prefs")
      .upsert({ user_id: userId, hidden_tasks: [...hiddenTasks], updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (!root.isConnected) return;
    if (error) {
      hiddenTasks = previous;
      paintCards();
      paintClocks();
      notify(translateDbError(error), "error");
    }
  }

  // ── 숙제표 순서 바꾸기(2026-12-18 사용자 요청: 지라 티켓처럼 끌어다 놓기) ─────────
  // 카드 머리(버튼이 아닌 곳)나 ⋮⋮ 손잡이를 끌면 카드가 떠오르고, 원래 자리는 점선 빈칸이 되어 따라다닌다.
  // 다른 카드는 FLIP(바뀌기 전 위치 → 새 위치로 미끄러짐)으로 비켜 준다. 터치는 손잡이로만(화면 스크롤과 겹치지 않게).
  // Esc 는 취소, 손잡이에서 화살표 키로 한 칸씩 옮긴다.

  const DRAG_START_PX = 6;
  const SLIDE_MS = 220;
  let press = null;
  let suppressClick = false;
  let orderSaveTimer = 0;
  let orderSaveFrom = null;
  let orderNoticeShown = false;

  const cardsInBox = () => [...cardsBox.querySelectorAll(":scope > [data-task-card]")];
  // 캐릭터가 없는 숙제표(is-empty)는 CSS order 로 늘 맨 뒤에 모인다. 끌기·화살표는 같은 묶음 안에서만 옮긴다.
  const groupOf = (card) => (card.classList.contains("is-empty") ? 1 : 0);
  const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  // mutate 로 DOM 순서를 바꾸고, 각 카드를 보이던 자리에서 새 자리로 미끄러지게 한다.
  function flipCards(mutate) {
    const cards = cardsInBox();
    const before = new Map(cards.map((card) => [card, card.getBoundingClientRect()]));
    mutate();
    if (reducedMotion()) return;
    for (const card of cards) {
      const from = before.get(card);
      const to = card.getBoundingClientRect();
      const dx = from.left - to.left;
      const dy = from.top - to.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      card.style.transition = "none";
      card.style.transform = `translate(${dx}px, ${dy}px)`;
      card.getBoundingClientRect(); // 시작 위치를 먼저 그리게
      card.style.transition = `transform ${SLIDE_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1)`;
      card.style.transform = "";
      clearTimeout(card._flipTimer);
      card._flipTimer = setTimeout(() => {
        card.style.transition = "";
        card.style.transform = "";
      }, SLIDE_MS + 40);
    }
  }

  function scrollParent(node) {
    for (let el = node.parentElement; el; el = el.parentElement) {
      const style = getComputedStyle(el);
      if (/(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight) return el;
    }
    return document.scrollingElement || document.documentElement;
  }

  // 보이는 숙제표 순서(DOM)를 전체 순서에 반영해 저장한다. 탭으로 가려진 숙제는 자리를 지킨다.
  function commitOrder(visibleKeys) {
    const full = orderedTasks().map((task) => String(task.key));
    const next = reorderSubset(full, visibleKeys);
    if (next.join("\u0000") === full.join("\u0000")) return false;
    orderSaveFrom ??= taskOrder.length ? [...taskOrder] : full;
    taskOrder = next;
    writeLocalOrder(next);
    clearTimeout(orderSaveTimer);
    orderSaveTimer = setTimeout(saveOrder, 400);
    return true;
  }

  async function saveOrder() {
    const previous = orderSaveFrom;
    const next = [...taskOrder];
    orderSaveFrom = null;
    if (!membersReady || !userId) return; // sql/031 전에는 이 기기에만
    const supabase = await getSupabase();
    const { error } = await supabase
      .from("homework_prefs")
      .upsert({ user_id: userId, task_order: next, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (!root.isConnected || !error) return;
    const raw = `${error.message || ""} ${error.details || ""} ${error.code || ""}`;
    if (/task_order|PGRST204|42703/i.test(raw)) {
      // sql/121 실행 전: 순서는 이 기기에 둔다.
      if (!orderNoticeShown) notify("순서를 이 기기에만 저장했어요. 다른 기기에서도 같게 보려면 Supabase에서 sql/121_homework_task_order.sql을 실행해 주세요.", "info");
      orderNoticeShown = true;
      return;
    }
    if (next.join() === taskOrder.join() && previous) {
      taskOrder = previous;
      writeLocalOrder(previous);
      paintCards();
    }
    notify(`순서를 저장하지 못했어요. ${translateDbError(error)}`, "error");
  }

  function announce(text) {
    const live = root.querySelector("[data-order-live]");
    if (live) live.textContent = text;
  }

  function startDrag(event) {
    const { card, key } = press;
    root.querySelector(".hw-page").classList.add("is-settled"); // 등장 연출(transform)이 FLIP 을 덮지 않게
    const rect = card.getBoundingClientRect();
    const ghost = card.cloneNode(true);
    ghost.classList.add("hw-drag-ghost");
    ghost.removeAttribute("data-task-card");
    ghost.setAttribute("aria-hidden", "true");
    ghost.inert = true;
    for (const node of ghost.querySelectorAll("[id]")) node.removeAttribute("id");
    Object.assign(ghost.style, { width: `${rect.width}px`, height: `${rect.height}px`, left: `${rect.left}px`, top: `${rect.top}px` });
    root.querySelector(".hw-page").append(ghost);
    card.classList.add("is-drag-slot");
    document.body.classList.add("is-hw-dragging");
    dragging = {
      key, card, ghost,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      x: event.clientX,
      y: event.clientY,
      startKeys: cardsInBox().map((item) => item.dataset.taskCard),
      lockUntil: 0,
      scroller: scrollParent(cardsBox),
      frame: 0,
    };
    sfx("tick");
    requestAnimationFrame(() => ghost.classList.add("is-lifted"));
    dragging.frame = requestAnimationFrame(autoScroll);
  }

  function moveGhost() {
    const { ghost, x, y, offsetX, offsetY } = dragging;
    ghost.style.left = `${x - offsetX}px`;
    ghost.style.top = `${y - offsetY}px`;
  }

  // 빈칸 옮기기: 포인터가 다른 카드 위에 있으면 그 카드의 앞쪽 반이면 앞, 뒤쪽 반이면 뒤로.
  // 같은 묶음 카드보다 아래·오른쪽 끝을 넘으면 묶음 맨 뒤로. 카드 자리는 transform 을 뺀 배치 기준(offset)으로 잰다.
  // 옮긴 뒤 줄이 다시 흘러 포인터 밑 카드가 바뀌어도 왔다 갔다 하지 않게, 포인터가 14px 더 움직여야 다시 옮긴다.
  function placeSlot() {
    if (!dragging || performance.now() < dragging.lockUntil) return;
    const { card: slot } = dragging;
    const box = cardsBox.getBoundingClientRect();
    const px = dragging.x - box.left;
    const py = dragging.y - box.top;
    if (dragging.moved && Math.hypot(px - dragging.moved.x, py - dragging.moved.y) < 14) return;
    const inside = (el) => px >= el.offsetLeft && px <= el.offsetLeft + el.offsetWidth && py >= el.offsetTop && py <= el.offsetTop + el.offsetHeight;
    if (inside(slot)) return;
    const group = cardsInBox().filter((card) => groupOf(card) === groupOf(slot));
    const others = group.filter((card) => card !== slot);
    if (!others.length) return;
    let ref; // 이 카드 앞에 빈칸을 넣는다(null 이면 묶음 맨 뒤)
    const target = others.find(inside);
    if (target) {
      // 같은 줄에 다른 카드가 있으면 왼쪽·오른쪽 반, 한 줄에 혼자면(모바일 한 줄 배치 등) 위·아래 반으로 정한다.
      const shareRow = group.some((card) => card !== target && Math.abs(card.offsetTop - target.offsetTop) < 4);
      const after = shareRow ? px > target.offsetLeft + target.offsetWidth / 2 : py > target.offsetTop + target.offsetHeight / 2;
      if (after ? target.nextElementSibling === slot : target.previousElementSibling === slot) return;
      ref = after ? target.nextElementSibling : target;
    } else {
      const last = others[others.length - 1];
      const bottom = Math.max(...group.map((card) => card.offsetTop + card.offsetHeight));
      const pastEnd = py > bottom || (py >= last.offsetTop && px > last.offsetLeft + last.offsetWidth);
      if (!pastEnd || group[group.length - 1] === slot) return;
      ref = last.nextElementSibling;
    }
    flipCards(() => cardsBox.insertBefore(slot, ref));
    dragging.lockUntil = performance.now() + 90;
    dragging.moved = { x: px, y: py };
    sfx("tick");
  }

  // 화면 위·아래 끝에 가까이 끌면 그쪽으로 스크롤한다(가까울수록 빠르게).
  function autoScroll() {
    if (!dragging) return;
    const edge = 80;
    const height = window.innerHeight;
    const { y, scroller } = dragging;
    const speed = y < edge ? -((edge - y) / edge) * 20 : y > height - edge ? ((y - (height - edge)) / edge) * 20 : 0;
    if (speed) {
      scroller.scrollBy(0, speed);
      placeSlot();
    }
    dragging.frame = requestAnimationFrame(autoScroll);
  }

  function endDrag(cancel) {
    const drag = dragging;
    if (!drag) return;
    cancelAnimationFrame(drag.frame);
    if (cancel) {
      const byKey = new Map(cardsInBox().map((card) => [card.dataset.taskCard, card]));
      flipCards(() => {
        for (const key of drag.startKeys) if (byKey.has(key)) cardsBox.append(byKey.get(key));
      });
    }
    const keys = cardsInBox().map((card) => card.dataset.taskCard);
    const changed = !cancel && keys.join("\u0000") !== drag.startKeys.join("\u0000");
    const finish = () => {
      drag.ghost.remove();
      drag.card.classList.remove("is-drag-slot");
      dragging = null;
      document.body.classList.remove("is-hw-dragging");
      if (changed || paintPending) paintCards();
      const placed = cardsBox.querySelector(`[data-task-card="${CSS.escape(drag.key)}"]`);
      if (placed && !reducedMotion()) {
        placed.classList.add("is-dropped");
        setTimeout(() => placed.classList.remove("is-dropped"), 450);
      }
    };
    if (changed) {
      commitOrder(keys);
      const name = visibleTasks().find((task) => String(task.key) === drag.key)?.name ?? "숙제";
      const visual = cardsInBox().filter((card) => groupOf(card) === groupOf(drag.card)).map((card) => card.dataset.taskCard);
      announce(`${name} 숙제표를 ${visual.indexOf(drag.key) + 1}번째로 옮겼어요`);
      sfx("check");
    } else if (cancel) sfx("uncheck");
    if (reducedMotion()) {
      finish();
      return;
    }
    // 떠 있던 카드가 빈칸 자리로 내려앉는다.
    const to = drag.card.getBoundingClientRect();
    drag.ghost.classList.remove("is-lifted");
    drag.ghost.classList.add("is-dropping");
    drag.ghost.style.left = `${to.left}px`;
    drag.ghost.style.top = `${to.top}px`;
    setTimeout(finish, SLIDE_MS);
  }

  function moveByKey(handle, step) {
    const card = handle.closest("[data-task-card]");
    if (!card) return;
    // 화면에 보이는 순서(같은 묶음)에서 이웃 카드와 자리를 바꾼다.
    const group = cardsInBox().filter((item) => groupOf(item) === groupOf(card));
    const keys = group.map((item) => item.dataset.taskCard);
    const moved = moveKey(keys, card.dataset.taskCard, step);
    if (moved.join("\u0000") === keys.join("\u0000")) {
      sfx("uncheck");
      return;
    }
    const neighbor = group[keys.indexOf(card.dataset.taskCard) + step];
    root.querySelector(".hw-page").classList.add("is-settled");
    flipCards(() => cardsBox.insertBefore(card, step < 0 ? neighbor : neighbor.nextElementSibling));
    const next = cardsInBox().map((item) => item.dataset.taskCard);
    commitOrder(next);
    sfx("tick");
    const name = visibleTasks().find((task) => String(task.key) === card.dataset.taskCard)?.name ?? "숙제";
    announce(`${name} 숙제표를 ${moved.indexOf(card.dataset.taskCard) + 1}번째로 옮겼어요`);
    handle.focus({ preventScroll: true });
    card.scrollIntoView?.({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
  }

  root.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || dragging) return;
    const card = event.target.closest("[data-task-card]");
    if (!card || card.parentElement !== cardsBox) return;
    const grip = event.target.closest("[data-drag-handle]");
    if (!grip) {
      // 손잡이가 아니면 카드 머리의 빈 곳에서만(버튼·링크는 그대로 눌리게). 터치는 스크롤과 겹치지 않게 손잡이로만.
      if (event.pointerType === "touch" || !event.target.closest(".hw-card-head")) return;
      if (event.target.closest("button, a, input, label, select, textarea, [role=group]")) return;
    } else event.preventDefault();
    press = { card, key: card.dataset.taskCard, x: event.clientX, y: event.clientY, id: event.pointerId };
  });

  const onPointerMove = (event) => {
    if (!root.isConnected) return detachDrag();
    if (!press || event.pointerId !== press.id) return;
    if (!dragging) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_START_PX) return;
      startDrag(event);
    }
    event.preventDefault();
    dragging.x = event.clientX;
    dragging.y = event.clientY;
    moveGhost();
    placeSlot();
  };
  const onPointerUp = (event) => {
    if (!root.isConnected) return detachDrag();
    if (!press || event.pointerId !== press.id) return;
    press = null;
    if (!dragging) return;
    suppressClick = true;
    setTimeout(() => (suppressClick = false), 80);
    endDrag(event.type === "pointercancel");
  };
  const onDragKey = (event) => {
    if (event.key === "Escape" && dragging) {
      event.preventDefault();
      press = null;
      endDrag(true);
    }
  };
  function detachDrag() {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
    window.removeEventListener("keydown", onDragKey);
    document.body.classList.remove("is-hw-dragging");
  }
  window.addEventListener("pointermove", onPointerMove, { passive: false });
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerUp);
  window.addEventListener("keydown", onDragKey);
  // 끌고 난 뒤 따라오는 클릭(손잡이·머리 버튼)은 무시한다.
  root.addEventListener("click", (event) => {
    if (!suppressClick) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  root.addEventListener("keydown", (event) => {
    const handle = event.target.closest?.("[data-drag-handle]");
    if (!handle || dragging) return;
    const step = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    moveByKey(handle, step);
  });

  // ── 이벤트 ────────────────────────────────────────────────

  // 휠로 표를 가로로 넘기다 끝에 닿아도, 같은 휠 동작(잠깐 멈추기 전까지)은 표에 붙잡아 화면이 따라 내려가지 않게 한다.
  // 끝에서 잠깐 멈췄다가 새로 굴리면 그때 화면이 스크롤된다(2026-10-20 사용자 요청).
  const WHEEL_HOLD_MS = 350;
  // 표가 다시 그려지면 요소가 바뀌므로 어느 숙제표인지(task key)로 기억한다.
  let wheelHold = { key: "", until: 0 };
  root.addEventListener("wheel", (event) => {
    const scroller = event.target.closest(".hw-tscroll");
    if (!scroller || event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    if (event.target.closest("input, textarea, select")) return;
    if (scroller.scrollWidth <= scroller.clientWidth) return;
    const now = performance.now();
    const key = scroller.closest("[data-task-card]")?.dataset.taskCard ?? "";
    const holding = wheelHold.key === key && now < wheelHold.until;
    const before = scroller.scrollLeft;
    const delta = event.deltaY * (event.deltaMode === 1 ? 20 : event.deltaMode === 2 ? scroller.clientWidth : 1);
    scroller.scrollLeft += delta;
    const moved = scroller.scrollLeft !== before;
    if (moved || holding) {
      event.preventDefault();
      wheelHold = { key, until: now + WHEEL_HOLD_MS };
    }
  }, { passive: false });

  root.addEventListener("click", async (event) => {
    if (event.target.closest("[data-alarm-open]")) {
      sfx("tick");
      alarmDialog.showModal();
      paintAlarm("[data-alarm-on]");
      return;
    }
    if (event.target === alarmDialog || event.target.closest("[data-alarm-close]")) {
      alarmDialog.close();
      return;
    }
    const method = event.target.closest("[data-alarm-method]");
    if (method) {
      const key = method.dataset.alarmMethod;
      sfx(alarm[key] ? "uncheck" : "check");
      saveAlarm({ ...alarm, [key]: !alarm[key] }, `[data-alarm-method="${key}"]`);
      if (key === "system" && alarm.system && alarm.on) await askPermission();
      return;
    }
    const lead = event.target.closest("[data-alarm-lead]");
    if (lead) {
      sfx("tick");
      saveAlarm({ ...alarm, lead: Number(lead.dataset.alarmLead) }, `[data-alarm-lead="${lead.dataset.alarmLead}"]`);
      return;
    }
    const alarmChar = event.target.closest("[data-alarm-char]");
    if (alarmChar) {
      const on = alarmChar.getAttribute("aria-pressed") !== "true";
      sfx(on ? "check" : "uncheck");
      const focus = `[data-alarm-char="${CSS.escape(alarmChar.dataset.alarmChar)}"][data-character="${alarmChar.dataset.character}"]`;
      saveAlarm(toggleCharacterAlarm(alarm, alarmChar.dataset.alarmChar, alarmChar.dataset.character, on), focus);
      return;
    }
    if (event.target.closest("[data-alarm-test]")) {
      if (alarm.system && alarm.on) await askPermission();
      const sample = alarmTasks()[0];
      ring("테스트 알림 · 숙제를 다시 할 수 있어요", [sample ? `${unitsOf(sample.task)[0].name} · ${sample.people[0].name}` : "숙제 이름 · 캐릭터 이름"]);
      if (!(alarm.system || alarm.sound || alarm.toast)) notify("알림 방법을 하나 이상 골라 주세요.", "error");
      return;
    }
    const sortButton = event.target.closest("[data-sort-mode]");
    if (sortButton) {
      sortModes = { ...sortModes, [sortButton.dataset.sortMode]: sortButton.dataset.mode };
      writeSortModes(sortModes);
      sfx("tick");
      paintCards();
      return;
    }
    const tabButton = event.target.closest("[data-tab]");
    if (tabButton) {
      tab = tabButton.dataset.tab;
      sfx("tick");
      paintCards();
      return;
    }
    const checkButton = event.target.closest("[data-check]");
    if (checkButton) {
      const task = findUnit(checkButton.dataset.check);
      const character = characters.find((item) => item.id === checkButton.dataset.character);
      if (task && character) await toggle(task, character, checkButton);
      return;
    }
    const dojoAdd = event.target.closest("[data-dojo-add]");
    if (dojoAdd) {
      await addPoints(dojoAdd.dataset.dojoAdd);
      return;
    }
    const dojoReset = event.target.closest("[data-dojo-reset]");
    if (dojoReset) {
      await resetPoints(dojoReset.dataset.dojoReset);
      return;
    }
    const dojoClear = event.target.closest("[data-dojo-clear]");
    if (dojoClear) {
      await clearToday(dojoClear.dataset.dojoClear);
      return;
    }
    const dojoUndoButton = event.target.closest("[data-dojo-undo]");
    if (dojoUndoButton) {
      await undoPoints(dojoUndoButton.dataset.dojoUndo);
      return;
    }
    const undoButton = event.target.closest("[data-undo]");
    if (undoButton) {
      await undo(undoButton.dataset.undo, undoButton.dataset.character);
      return;
    }
    const timeButton = event.target.closest("[data-set-time]");
    if (timeButton) {
      const task = findUnit(timeButton.dataset.setTime);
      const character = characters.find((item) => item.id === timeButton.dataset.character);
      if (task && character) openTime(task, character);
      return;
    }
    if (event.target.closest("[data-time-close]")) {
      timeDialog.close();
      return;
    }
    if (event.target === timeDialog) {
      timeDialog.close();
      return;
    }
    const fold = event.target.closest("[data-fold]");
    if (fold) {
      const key = fold.dataset.fold;
      folds[key] = fold.getAttribute("aria-expanded") === "true";
      writeFolds(folds);
      sfx("tick");
      paintCards();
      root.querySelector(`[data-fold="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
      return;
    }
    const manage = event.target.closest("[data-manage]");
    if (manage) {
      const key = manage.dataset.manage;
      if (managing.has(key)) managing.delete(key);
      else managing.add(key);
      sfx("tick");
      paintCards();
      return;
    }
    const hideButton = event.target.closest("[data-hide-task]");
    if (hideButton) {
      const task = allTasks().find((item) => item.key === hideButton.dataset.hideTask);
      if (task && window.confirm(`"${task.name}" 숙제 카드를 숨길까요? 기록은 그대로 두고, 위의 "다시 보이기"로 되돌릴 수 있어요.`)) await setHidden(task.key, true);
      return;
    }
    const showButton = event.target.closest("[data-show-task]");
    if (showButton) {
      await setHidden(showButton.dataset.showTask, false);
      return;
    }
    if (event.target.closest("[data-add-open]")) {
      addForm.hidden = !addForm.hidden;
      sfx("tick");
      if (!addForm.hidden) addForm.elements.name.focus();
      return;
    }
    const deleteButton = event.target.closest("[data-delete-task]");
    if (deleteButton) {
      const task = tasks.find((item) => item.id === deleteButton.dataset.deleteTask);
      if (!task || !window.confirm(`"${task.name}" 숙제를 지울까요? 체크 기록도 함께 지워져요.`)) return;
      const supabase = await getSupabase();
      // 체크 기록은 task_key 로만 이어져 있어 함께 지운다.
      const removed = await supabase.from("homework_checks").delete().eq("task_key", task.id);
      if (removed.error) {
        notify(translateDbError(removed.error), "error");
        return;
      }
      if (membersReady) {
        const unlinked = await supabase.from("homework_members").delete().eq("task_key", task.id);
        if (unlinked.error) {
          notify(translateDbError(unlinked.error), "error");
          return;
        }
      }
      const { error } = await supabase.from("homework_tasks").delete().eq("id", task.id);
      if (!root.isConnected) return;
      if (error) {
        notify(translateDbError(error), "error");
        return;
      }
      sfx("fail");
      notify("숙제를 지웠습니다.", "info");
      await load();
    }
  });

  root.addEventListener("change", async (event) => {
    if (event.target.matches("[data-alarm-on]")) {
      const on = event.target.checked;
      sfx(on ? "check" : "uncheck");
      saveAlarm({ ...alarm, on }, "[data-alarm-on]");
      // 켜는 순간(사용자 동작)에 알림 허락을 묻고, 소리 장치도 깨워 둔다(새로 고친 뒤 첫 소리가 막히지 않게).
      if (on && alarm.system) await askPermission();
      return;
    }
    const alarmTask = event.target.closest("[data-alarm-task]");
    if (alarmTask) {
      sfx(alarmTask.checked ? "check" : "uncheck");
      saveAlarm(toggleTaskAlarm(alarm, alarmTask.dataset.alarmTask, alarmTask.checked), `[data-alarm-task="${CSS.escape(alarmTask.dataset.alarmTask)}"]`);
      return;
    }
    if (event.target === readyToggle || event.target === soonToggle) {
      writeFlag(event.target === readyToggle ? READY_ONLY_KEY : SOON_KEY, event.target.checked);
      sfx(event.target.checked ? "check" : "uncheck");
      paintCards();
      return;
    }
    const enable = event.target.closest("[data-enable]");
    if (enable) {
      const task = allTasks().find((item) => item.key === enable.dataset.enable);
      const character = characters.find((item) => item.id === enable.dataset.character);
      if (task && character) await setEnabled(task, character, enable);
    }
  });

  root.addEventListener("keydown", async (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    const input = event.target.closest("[data-dojo-input]");
    if (!input) return;
    event.preventDefault();
    await addPoints(input.dataset.dojoInput);
  });

  timeForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const task = findUnit(timeDialog.dataset.task);
    const character = characters.find((item) => item.id === timeDialog.dataset.character);
    if (!task || !character) return;
    const parsed = readBossTime(Object.fromEntries(["year", "month", "day", "hour", "minute"].map((name) => [name, timeForm.elements[name].value])));
    if (parsed.error) {
      notify(parsed.error, "error");
      return;
    }
    if (parsed.value > Date.now() + 1000) {
      notify("아직 지나지 않은 시각은 기록할 수 없습니다.", "error");
      return;
    }
    const previous = checkedAt(task, character);
    if (previous && Math.floor(new Date(previous).getTime() / 60000) === Math.floor(parsed.value / 60000)) {
      timeDialog.close();
      notify("이미 그 시각으로 기록되어 있습니다.", "info");
      return;
    }
    timeDialog.close();
    await commit(task, character, new Date(parsed.value).toISOString());
  });

  addForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = addForm.elements.name.value.trim();
    const kind = addForm.elements.reset_kind.value;
    if (!name) {
      notify("숙제 이름을 적어 주세요.", "error");
      addForm.elements.name.focus();
      return;
    }
    if (!RESET_KINDS[kind] || RESET_KINDS[kind].builtInOnly) return;
    const button = addForm.querySelector("[type=submit]");
    button.disabled = true;
    const supabase = await getSupabase();
    const { data: created, error } = await supabase.from("homework_tasks").insert({ name, reset_kind: kind, sort_order: tasks.length }).select("id").single();
    if (!root.isConnected) return;
    button.disabled = false;
    if (error) {
      notify(translateDbError(error), "error");
      return;
    }
    // 새 숙제는 처음에 모든 캐릭터를 보여 준다. 필요 없는 캐릭터는 + 로 뺀다.
    if (membersReady && created?.id && characters.length) {
      const linked = await supabase.from("homework_members").insert(characters.map((character) => ({ character_id: character.id, task_key: String(created.id) })));
      if (linked.error) notify(translateDbError(linked.error), "error");
    }
    sfx("check");
    burstAt(button, BURST_COLORS.success, 18, 0.9);
    addForm.reset();
    addForm.hidden = true;
    await load();
  });

  // 시계는 1초마다 글자만, 남은 시간은 30초마다 글자만 고친다(다시 그리지 않음).
  let ticks = 0;
  const timer = setInterval(() => {
    if (!root.isConnected) {
      clearInterval(timer);
      detachDrag();
      return;
    }
    ticks += 1;
    paintClocks();
    scanAlarms();
    const activeCount = seasonalHomework().length;
    if (activeCount !== seasonalCount) {
      seasonalCount = activeCount;
      if (!activeCount && tab === "seasonal") tab = "all";
      paintCards();
    } else if (Date.now() >= nextSeasonalRefresh) paintCards();
    refreshRemains(ticks % 30 !== 0);
  }, 1000);

  buildClocks();
  paintTabs();
  paintAlarmButton();
  await load();
}
