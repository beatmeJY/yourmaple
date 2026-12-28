import { DAY_MS } from "./boss-cooldown.js";
import { isBattleMageJob, isCygnusJob, maxLevelOf } from "./job-label.js";

// 숙제 초기화 규칙 (2026-10-10 사용자 결정)
// - daily: 매일 00시(이 기기 시간)에 초기화. 예: 무릉도장
// - after6h: 끝낸 시각부터 6시간 뒤. 예: 웨딩 파티 퀘스트 (2026-10-11 사용자 요청, 직접 추가 숙제에서는 고르지 않음)
// - after24h: 끝낸 시각부터 24시간 뒤. 예: 파풀라투스, 차원의 균열 조각
// - after7d: 끝낸 시각부터 7일 뒤. 예: 피아누스
export const RESET_KINDS = {
  daily: { id: "daily", label: "매일 00시", short: "00시" },
  dailyKst: { id: "dailyKst", label: "매일 00시 (한국 시간)", short: "00시", builtInOnly: true },
  after30m: { id: "after30m", label: "끝낸 뒤 30분", short: "30분", builtInOnly: true },
  after2h: { id: "after2h", label: "끝낸 뒤 2시간", short: "2시간", builtInOnly: true },
  after6h: { id: "after6h", label: "끝낸 뒤 6시간", short: "6시간", builtInOnly: true },
  after24h: { id: "after24h", label: "끝낸 뒤 24시간", short: "24시간" },
  after7d: { id: "after7d", label: "끝낸 뒤 7일", short: "7일" },
};

// 자쿰·혼테일·핑크빈 (2026-10-11 사용자 요청): 입장한 시각 기준.
// 자쿰·혼테일은 노말·카오스를 따로 세고 각각 24시간, 핑크빈은 7일(카오스 없음). 혼테일 카오스는 아직 게임에 없어 막아 둔다.
// 숙제표는 보스마다 카드 하나(key: 표시 캐릭터 기준), 끝낸 시각은 모드마다(homework_checks.task_key = 모드 key).
export const RAIDS = [
  // 몬스터파크: 하루 2회를 1회·2회 칸으로 따로 체크(2026-10-28 사용자 요청, 이전엔 체크 한 번). 1회 칸 key 는 예전 체크와 같다.
  // 만렙이 되면 못 들어가므로 시그너스는 119까지(belowMaxLevel).
  { key: "monster-park", name: "몬스터파크", type: "던전", kind: "daily", minLevel: 50, maxLevel: 129, belowMaxLevel: true, sub: "50~129레벨(시그너스 119) · 하루 2회 · 매일 00시 초기화", modes: [{ key: "monster-park", label: "1회", short: "몬파1" }, { key: "monster-park-2", label: "2회", short: "몬파2" }] },
  { key: "zakum", name: "자쿰", kind: "after24h", modes: [{ key: "zakum-normal", label: "노말", short: "자쿰" }, { key: "zakum-chaos", label: "카오스", short: "카쿰" }] },
  { key: "horntail", name: "혼테일", kind: "after24h", modes: [{ key: "horntail-normal", label: "노말", short: "혼테일" }, { key: "horntail-chaos", label: "카오스", short: "카혼", disabled: true }] },
  { key: "pinkbean", name: "핑크빈", kind: "after7d", modes: [{ key: "pinkbean", label: "입장", short: "핑크빈" }] },
  // 파티 퀘스트 (2026-10-11 사용자 요청): 웨딩은 입장 후 6시간, 크림슨·말레이시아는 입장 후 7일.
  { key: "wedding-pq", name: "웨딩 파퀘", type: "파티 퀘스트", kind: "after6h", modes: [{ key: "wedding-pq", label: "입장", short: "웨딩" }] },
  // 크림슨우드는 시그너스·배틀메이지가 못 간다(2026-10-28 사용자). 숙제표에서 빼지 않고 "참여 불가" 칸으로 보인다.
  { key: "crimson-pq", name: "크림슨 파퀘", type: "파티 퀘스트", kind: "after7d", blocksJob: (job) => isCygnusJob(job) || isBattleMageJob(job), modes: [{ key: "crimson-pq", label: "입장", short: "크림슨" }] },
  { key: "malaysia-pq", name: "말레이시아 파퀘", type: "파티 퀘스트", kind: "after7d", modes: [{ key: "malaysia-pq", label: "입장", short: "말레이" }] },
];

// 공식 이벤트: https://maple.land/board/events/o2n8rme35zch7jvkc26dv3qn
const CHRISTMAS_2026_END = Date.parse("2027-01-07T00:00:00+09:00");
const CHRISTMAS_2026 = { event: "크리스마스", until: CHRISTMAS_2026_END, endLabel: "2027.01.07 00:00" };
const CHRISTMAS_2026_TASKS = [
  { key: "christmas-2026-soda", img: "img/christmas-2026/soda.png", name: "특제 소다", short: "소다", kind: "dailyKst", minLevel: 30, glyph: "🥤", hue: 165, sub: "산타 카밀라의 특제 소다 만들기 · Lv.30 이상 · 매일 1회 (한국 시간)" },
  { key: "christmas-2026-shoulder", img: "img/christmas-2026/shoulder.png", name: "크리스마스 견장", short: "견장", kind: "after2h", minLevel: 13, maxLevel: 200, glyph: "🎄", hue: 150, sub: "클리프의 부탁 · Lv.13~200 · 2시간마다" },
  { key: "christmas-2026-scroll", img: "img/christmas-2026/scroll.png", name: "크리스마스 견장 전용 혼돈의 주문서 60%", short: "견장 혼줌60%", kind: "after30m", minLevel: 13, maxLevel: 200, glyph: "📜", hue: 38, sub: "토르는 어디에? · Lv.13~200 · 30분마다" },
].map((task) => ({ ...task, ...CHRISTMAS_2026 }));

// 황금사원 미니던전(공식 이벤트: https://maple.land/board/events/agphah8s33r2bfm0aqdsnk9w).
// 골든 티켓을 하루 2장 받는다(사용자 확인 2026-12-28): 관광객 유치는 캐릭터마다 하루 1회,
// 조각 10개로 바꾸는 재활용 티켓은 계정마다 하루 1회. 티켓은 받은 뒤 12시간이 지나면 사라진다.
// 게임의 하루 초기화 시각은 공지에 없어 한국 시간 자정으로 둔다. 숙제표는 티켓을 "받은 것"을 체크한다.
export const GOLDEN_TICKET_MS = 12 * 3_600_000;
const GOLDEN_TEMPLE_START = Date.parse("2026-12-24T00:00:00+09:00"); // 12/24 점검 뒤 시작
const GOLDEN_TEMPLE_END = Date.parse("2027-02-01T00:00:00+09:00");
const GOLDEN_TEMPLE_TASKS = [
  {
    key: "golden-temple", name: "황금사원", kind: "dailyKst", minLevel: 15, glyph: "🎫", hue: 45, ticketMs: GOLDEN_TICKET_MS,
    event: "황금사원", from: GOLDEN_TEMPLE_START, until: GOLDEN_TEMPLE_END, endLabel: "2027.02.01 00:00",
    sub: "골든 티켓 받기 · Lv.15 이상 · 하루 2장 · 티켓은 12시간 뒤 사라짐",
    modes: [
      { key: "golden-temple-tour", label: "관광객 유치", short: "황금 유치", rule: "캐릭터마다 하루 1회" },
      { key: "golden-temple-recycle", label: "재활용 티켓", short: "황금 재활용", rule: "계정마다 하루 1회 · 조각 10개", scope: "account" },
    ],
  },
];

/** 지금 진행 중인 기간 한정 숙제. 끝난 이벤트는 표에서만 빠지고 체크 기록은 남는다. */
export function seasonalHomework(now = Date.now()) {
  return [...CHRISTMAS_2026_TASKS, ...GOLDEN_TEMPLE_TASKS].filter((task) => (task.from == null || now >= task.from) && now < task.until);
}

/**
 * 계정마다 하루 1회인 칸(황금사원 재활용 티켓): 같은 계정의 다른 캐릭터가 이번 주기에 이미 받았는가.
 * siblings: [{ id, checkedAt }] — 같은 계정의 다른 캐릭터들. 받은 캐릭터가 있으면 { id, done, next }, 없으면 null.
 */
export function accountTaken(kind, siblings, now) {
  for (const sibling of siblings) {
    const state = homeworkState(kind, sibling.checkedAt ?? null, now);
    if (state.done) return { id: sibling.id, ...state };
  }
  return null;
}

/** 받은 티켓이 사라지기까지 남은 ms. 이미 사라졌거나 받은 기록이 없으면 0. */
export function ticketLeft(checkedAt, now, ticketMs = GOLDEN_TICKET_MS) {
  const at = toMillis(checkedAt);
  return at == null ? 0 : Math.max(0, at + ticketMs - now);
}

/** 레벨 제한은 숙제표·캐릭터 카드에서 함께 사용합니다. job: 직업 이름(만렙이 다른 직업, 예: 시그너스 120). */
export function homeworkLevelAllowed(task, level, job = null) {
  const rule = task.parent ?? task;
  if (rule.minLevel == null && rule.maxLevel == null) return true;
  if (level == null || !Number.isFinite(Number(level))) return false;
  const max = rule.belowMaxLevel ? Math.min(rule.maxLevel ?? Infinity, maxLevelOf(job) - 1) : rule.maxLevel;
  return (rule.minLevel == null || Number(level) >= rule.minLevel) && (max == null || Number(level) <= max);
}

/** 직업 때문에 참여할 수 없는 숙제인가(예: 크림슨 파퀘의 시그너스·배틀메이지). */
export function homeworkJobBlocked(task, job) {
  const rule = task.parent ?? task;
  return Boolean(rule.blocksJob?.(job));
}

/** 다시 할 수 있기까지 걸리는 시간(ms). daily 는 쓰지 않는다(00시 기준). */
export function periodMs(kind) {
  if (kind === "after30m") return 30 * 60_000;
  if (kind === "after2h") return 2 * 3_600_000;
  if (kind === "after6h") return 6 * 3_600_000;
  if (kind === "after7d") return 7 * DAY_MS;
  return DAY_MS;
}

export function startOfDay(now) {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function nextMidnight(now) {
  const date = new Date(now);
  date.setHours(24, 0, 0, 0);
  return date.getTime();
}

function toMillis(value) {
  if (value == null || value === "") return null;
  const ms = typeof value === "number" ? value : new Date(value).getTime();
  return Number.isNaN(ms) ? null : ms;
}

/**
 * 숙제 한 칸의 상태. checkedAt: 마지막으로 끝낸 시각(없으면 null).
 * 결과: { done, next } — done 이면 next(다시 할 수 있는 시각, ms)까지 기다린다. 아니면 next 는 null.
 */
export function homeworkState(kind, checkedAt, now) {
  const at = toMillis(checkedAt);
  if (at == null) return { done: false, next: null };
  if (kind === "dailyKst") {
    const offset = 9 * 3_600_000; // Asia/Seoul (UTC+09:00)
    const start = Math.floor((now + offset) / DAY_MS) * DAY_MS - offset;
    return at >= start ? { done: true, next: start + DAY_MS } : { done: false, next: null };
  }
  if (kind === "daily") {
    // 오늘 00시 이후에 끝냈으면 오늘 몫은 했다. 다음 00시에 다시.
    return at >= startOfDay(now) ? { done: true, next: nextMidnight(now) } : { done: false, next: null };
  }
  const period = periodMs(kind);
  const next = at + period;
  return now < next ? { done: true, next } : { done: false, next: null };
}

/** 남은 시간 짧게: 2일 3시간 · 5시간 12분 · 8분 · 1분 미만 */
export function shortRemain(ms) {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  if (days) return hours ? `${days}일 ${hours}시간` : `${days}일`;
  if (hours) return rest ? `${hours}시간 ${rest}분` : `${hours}시간`;
  if (rest) return `${rest}분`;
  return "1분 미만";
}

/** 시계 표시: 05:12:09 (24시간 넘으면 1일 05:12:09) */
export function clockRemain(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86400);
  const two = (value) => String(value).padStart(2, "0");
  const time = `${two(Math.floor((total % 86400) / 3600))}:${two(Math.floor((total % 3600) / 60))}:${two(total % 60)}`;
  return days ? `${days}일 ${time}` : time;
}

// ── 무릉도장 통합 점수 (2026-10-11 사용자 결정) ──────────────────────────
// 사용자는 게임에 보이는 "현재 통합 점수"를 적는다. 오늘 번 점수 = 오늘 00시 전 마지막 기록부터 오른 만큼.
// 오늘 3,500점을 벌면 그날 무릉 숙제 완료. 12,000점 초기화는 사용자가 누를 때 기록(kind: reset)한다.
export const DOJO_DAILY_GOAL = 3500;
export const DOJO_RESET_POINTS = 12000;

/** 기기 시간 기준 날짜 "2026-10-11" */
export function localDay(now) {
  const date = new Date(now);
  const two = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/**
 * 기록을 날짜별로 묶어 그날 번 점수를 센다. entries: [{ total, kind, recorded_at }] (순서 상관없음)
 * - 이전 기록보다 오른 만큼이 그 기록의 변화(change).
 * - reset 기록과 점수가 줄어든 기록은 게임에서 초기화한 것으로 보고 0으로 센다.
 * - clear 기록(오늘 초기화)은 그날 쌓은 점수를 0으로 되돌린다. 통합 점수는 그대로.
 * - 맨 처음 기록은 비교할 이전 기록이 없어 change 가 null(그날은 partial: 기준 없음).
 * 결과: 날짜 오름차순 [{ day, earned, partial, last, entries: [{ ...entry, change }] }]
 */
export function dojoDays(entries) {
  const sorted = [...(entries ?? [])].sort((left, right) => new Date(left.recorded_at) - new Date(right.recorded_at));
  const days = [];
  let ref = null;
  for (const entry of sorted) {
    const total = Number(entry.total) || 0;
    const day = localDay(new Date(entry.recorded_at).getTime());
    let change;
    if (entry.kind === "reset" || entry.kind === "clear") change = 0;
    else if (ref == null) change = null;
    else change = Math.max(0, total - ref);
    ref = total;
    let bucket = days[days.length - 1];
    if (!bucket || bucket.day !== day) {
      bucket = { day, earned: 0, partial: false, last: total, entries: [] };
      days.push(bucket);
    }
    // 오늘 초기화(clear): 그날 쌓은 점수를 0으로 되돌리고 이 점수부터 다시 센다.
    if (entry.kind === "clear") {
      bucket.earned = 0;
      bucket.partial = false;
    }
    if (change == null) bucket.partial = true;
    else bucket.earned += change;
    bucket.last = total;
    bucket.entries.push({ ...entry, change });
  }
  return days;
}

/** 지금 통합 점수와 오늘 번 점수. 기록이 없으면 total·today 가 null. */
export function dojoProgress(entries, now) {
  const days = dojoDays(entries);
  if (!days.length) return { total: null, today: null, partial: false, lastAt: null };
  const last = days[days.length - 1];
  const lastEntry = last.entries[last.entries.length - 1];
  const today = last.day === localDay(now) ? last : null;
  return {
    total: last.last,
    today: today ? today.earned : 0,
    partial: today ? today.partial : false,
    lastAt: lastEntry.recorded_at,
  };
}

/** 12,000점 초기화: 12,000점을 빼고 넘친 점수는 남긴다(0 아래로는 내려가지 않음). */
export function resetDojoTotal(total) {
  return Math.max(0, (Number(total) || 0) - DOJO_RESET_POINTS);
}

/** 다시 가능한 날: "오늘" · "내일" · "10.14" */
export function availableDay(next, now) {
  if (localDay(next) === localDay(now)) return "오늘";
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (localDay(next) === localDay(tomorrow.getTime())) return "내일";
  const date = new Date(next);
  return `${date.getMonth() + 1}.${date.getDate()}`;
}

/** 다시 가능한 시각 "01:13" */
export function availableTime(next) {
  const date = new Date(next);
  const two = (value) => String(value).padStart(2, "0");
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** 한 줄로 쓸 때: 오늘이면 "14:30", 내일이면 "내일 14:30", 그 밖이면 "10.14 14:30" */
export function availableLabel(next, now) {
  const day = availableDay(next, now);
  return day === "오늘" ? availableTime(next) : `${day} ${availableTime(next)}`;
}
