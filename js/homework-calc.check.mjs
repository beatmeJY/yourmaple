import assert from "node:assert/strict";
import { clockRemain, homeworkState, nextMidnight, shortRemain, startOfDay } from "./homework-calc.js";

const at = (text) => new Date(text).getTime();
const HOUR = 3600_000;

// 00시 초기화: 오늘 01시에 했으면 오늘 23시에도 완료, 다음 날 00시 1분에는 다시 할 수 있다
const now = at("2026-10-11T23:00:00");
assert.equal(startOfDay(now), at("2026-10-11T00:00:00"));
assert.equal(nextMidnight(now), at("2026-10-12T00:00:00"));
assert.deepEqual(homeworkState("daily", at("2026-10-11T01:00:00"), now), { done: true, next: at("2026-10-12T00:00:00") });
assert.deepEqual(homeworkState("daily", at("2026-10-10T23:59:00"), now), { done: false, next: null });
assert.deepEqual(homeworkState("daily", at("2026-10-11T01:00:00"), at("2026-10-12T00:01:00")), { done: false, next: null });
// 경계: 00시 정각에 한 것은 그날 몫
assert.equal(homeworkState("daily", at("2026-10-11T00:00:00"), now).done, true);

// 24시간: 어제 22시에 했으면 오늘 21:59에는 대기, 22:00에는 가능
const last = at("2026-10-10T22:00:00");
assert.deepEqual(homeworkState("after24h", last, at("2026-10-11T21:59:00")), { done: true, next: last + 24 * HOUR });
assert.deepEqual(homeworkState("after24h", last, at("2026-10-11T22:00:00")), { done: false, next: null });

// 7일
assert.equal(homeworkState("after7d", last, last + 7 * 24 * HOUR - 1).done, true);
assert.equal(homeworkState("after7d", last, last + 7 * 24 * HOUR).done, false);

// 기록 없음·잘못된 값
assert.deepEqual(homeworkState("daily", null, now), { done: false, next: null });
assert.deepEqual(homeworkState("after24h", "", now), { done: false, next: null });
assert.deepEqual(homeworkState("after24h", "not a date", now), { done: false, next: null });
// ISO 문자열도 받는다
assert.equal(homeworkState("after24h", new Date(last).toISOString(), at("2026-10-11T12:00:00")).done, true);

assert.equal(shortRemain(30_000), "1분 미만");
assert.equal(shortRemain(8 * 60_000), "8분");
assert.equal(shortRemain(5 * HOUR + 12 * 60_000), "5시간 12분");
assert.equal(shortRemain(2 * 24 * HOUR + 3 * HOUR), "2일 3시간");
assert.equal(clockRemain(5 * HOUR + 12 * 60_000 + 9_000), "05:12:09");
assert.equal(clockRemain(26 * HOUR), "1일 02:00:00");

console.log("homework ok");

import { DOJO_DAILY_GOAL, availableDay, availableLabel, availableTime, dojoDays, dojoProgress, localDay, resetDojoTotal } from "./homework-calc.js";

const day1 = at("2026-10-11T10:00:00");
assert.equal(localDay(day1), "2026-10-11");
const iso = (text) => new Date(text).toISOString();
// 어제 8,000 → 오늘 9,200 → 11,500: 오늘 3,500 (완료)
const log = [
  { total: 8000, kind: "set", recorded_at: iso("2026-10-10T22:00:00") },
  { total: 11500, kind: "set", recorded_at: iso("2026-10-11T12:00:00") },
  { total: 9200, kind: "set", recorded_at: iso("2026-10-11T09:00:00") },
];
const progress = dojoProgress(log, at("2026-10-11T13:00:00"));
assert.deepEqual(progress, { total: 11500, today: 3500, partial: false, lastAt: iso("2026-10-11T12:00:00") });
assert.ok(progress.today >= DOJO_DAILY_GOAL);
// 오늘 기록이 아직 없으면 오늘 0, 통합 점수는 마지막 값
assert.deepEqual(dojoProgress(log, at("2026-10-12T08:00:00")), { total: 11500, today: 0, partial: false, lastAt: iso("2026-10-11T12:00:00") });
// 처음 적은 날은 기준이 없어 partial, 그 뒤 오른 만큼만 센다
const first = dojoProgress([
  { total: 5000, kind: "set", recorded_at: iso("2026-10-11T09:00:00") },
  { total: 5600, kind: "set", recorded_at: iso("2026-10-11T11:00:00") },
], at("2026-10-11T12:00:00"));
assert.deepEqual([first.total, first.today, first.partial], [5600, 600, true]);
// 12,000 초기화(reset) 뒤에는 그 점수부터 다시 센다. 줄어든 기록도 초기화로 보고 0
const withReset = dojoDays([
  { total: 11800, kind: "set", recorded_at: iso("2026-10-10T20:00:00") },
  { total: 12500, kind: "set", recorded_at: iso("2026-10-11T09:00:00") },
  { total: 500, kind: "reset", recorded_at: iso("2026-10-11T09:05:00") },
  { total: 1800, kind: "set", recorded_at: iso("2026-10-11T12:00:00") },
  { total: 300, kind: "set", recorded_at: iso("2026-10-11T13:00:00") },
]);
assert.equal(withReset.length, 2);
assert.equal(withReset[1].earned, 700 + 0 + 1300 + 0);
assert.deepEqual(withReset[1].entries.map((entry) => entry.change), [700, 0, 1300, 0]);
assert.equal(withReset[0].partial, true);
assert.deepEqual(dojoProgress([], day1), { total: null, today: null, partial: false, lastAt: null });
assert.equal(resetDojoTotal(12000), 0);
assert.equal(resetDojoTotal(12350), 350);
assert.equal(resetDojoTotal(5000), 0);
assert.equal(availableLabel(at("2026-10-11T14:30:00"), day1), "14:30");
assert.equal(availableLabel(at("2026-10-12T08:05:00"), day1), "내일 08:05");
assert.equal(availableLabel(at("2026-10-14T08:05:00"), day1), "10.14 08:05");
assert.equal(availableDay(at("2026-10-11T23:59:00"), day1), "오늘");
assert.equal(availableDay(at("2026-10-12T00:00:00"), day1), "내일");
assert.equal(availableDay(at("2026-11-01T09:00:00"), at("2026-10-31T23:00:00")), "내일");
assert.equal(availableTime(at("2026-10-12T01:13:00")), "01:13");

// 오늘 초기화(clear): 오늘 쌓은 점수만 0, 그 뒤 오른 만큼 다시 센다. 통합 점수는 그대로
const cleared = dojoProgress([
  { total: 8000, kind: "set", recorded_at: iso("2026-10-10T22:00:00") },
  { total: 9200, kind: "set", recorded_at: iso("2026-10-11T09:00:00") },
  { total: 9200, kind: "clear", recorded_at: iso("2026-10-11T09:30:00") },
  { total: 9700, kind: "set", recorded_at: iso("2026-10-11T12:00:00") },
], at("2026-10-11T13:00:00"));
assert.deepEqual([cleared.total, cleared.today, cleared.partial], [9700, 500, false]);

// 6시간(웨딩 파퀘)
import { periodMs } from "./homework-calc.js";
assert.equal(periodMs("after6h"), 6 * HOUR);
assert.equal(homeworkState("after6h", last, last + 6 * HOUR - 1).done, true);
assert.equal(homeworkState("after6h", last, last + 6 * HOUR).done, false);

console.log("dojo score log ok");

// 몬스터파크: 50~129레벨(시그너스 119), 하루 2회를 1회·2회 칸으로 따로 체크하고 00시에 다시 가능(2026-10-28 변경).
import { RAIDS, homeworkJobBlocked, homeworkLevelAllowed } from "./homework-calc.js";
const park = RAIDS.find(task => task.key === "monster-park");
assert.equal(park.kind, "daily"); assert.deepEqual(park.modes.map(mode=>mode.key),["monster-park","monster-park-2"]);
for (const [level, allowed] of [[49,false],[50,true],[129,true],[130,false],[null,false]]) {
  assert.equal(homeworkLevelAllowed(park,level),allowed);
  assert.equal(homeworkLevelAllowed({parent:park},level),allowed);
}
assert.equal(homeworkLevelAllowed(RAIDS.find(task=>task.key==='zakum'),20),true);
// 시그너스(만렙 120)는 119까지, 다른 직업은 129까지. 자쿰 같은 레벨 제한 없는 숙제는 직업과 상관없다.
for (const [level, job, allowed] of [[119,"소울마스터",true],[120,"소울마스터",false],[120,"나이트워커",false],[120,"히어로",true],[129,null,true]]) {
  assert.equal(homeworkLevelAllowed({parent:park},level,job),allowed);
}
assert.equal(homeworkLevelAllowed(RAIDS.find(task=>task.key==='zakum'),125,"소울마스터"),true);
// 배틀메이지(만렙 200)는 몬파 129까지 그대로
assert.equal(homeworkLevelAllowed({parent:park},129,"배틀메이지"),true);
// 크림슨 파퀘: 시그너스·배틀메이지는 참여 불가, 다른 숙제·직업은 상관없음
const crimson = RAIDS.find(task=>task.key==='crimson-pq');
for (const [job, blocked] of [["소울마스터",true],["스트라이커",true],["배틀메이지",true],["히어로",false],[null,false]]) {
  assert.equal(homeworkJobBlocked(crimson,job),blocked);
  assert.equal(homeworkJobBlocked({parent:crimson},job),blocked);
}
assert.equal(homeworkJobBlocked(RAIDS.find(task=>task.key==='malaysia-pq'),"소울마스터"),false);
const parkDone=at("2026-10-27T23:59:00");
assert.equal(homeworkState(park.kind,parkDone,at("2026-10-27T23:59:59")).done,true);
assert.equal(homeworkState(park.kind,parkDone,at("2026-10-28T00:00:00")).done,false);
console.log("monster park level / daily reset ok");

import { seasonalHomework } from "./homework-calc.js";
const christmasComplete = Date.parse("2026-12-12T23:45:00+09:00");
const eventEnd = Date.parse("2027-01-07T00:00:00+09:00");
const christmas = seasonalHomework(christmasComplete);
assert.equal(christmas.length, 3);
const [soda, shoulder, scroll] = christmas;
const sodaReset = Date.parse("2026-12-13T00:00:00+09:00");
for (const [task, reset] of [[soda, sodaReset], [shoulder, christmasComplete + 120 * 60_000], [scroll, christmasComplete + 30 * 60_000]]) {
  assert.deepEqual(homeworkState(task.kind, null, christmasComplete), { done: false, next: null });
  assert.deepEqual(homeworkState(task.kind, christmasComplete, reset - 1), { done: true, next: reset });
  assert.deepEqual(homeworkState(task.kind, christmasComplete, reset), { done: false, next: null });
}
assert.equal(homeworkLevelAllowed(soda, 29), false);
assert.equal(homeworkLevelAllowed(soda, 30), true);
for (const task of [shoulder, scroll]) {
  assert.equal(homeworkLevelAllowed(task, 12), false);
  assert.equal(homeworkLevelAllowed(task, 13), true);
  assert.equal(homeworkLevelAllowed(task, 200), true);
  assert.equal(homeworkLevelAllowed(task, 201), false);
}
assert.equal(seasonalHomework(eventEnd - 1).filter((task) => task.event === "크리스마스").length, 3);
assert.deepEqual(seasonalHomework(eventEnd).map((task) => task.key), ["golden-temple"]);
console.log("Christmas homework: KST midnight, 2h / 30m, levels and event end ok");

assert.match(scroll.name, /혼돈의 주문서 60%/);
for (const task of christmas) assert.ok(task.key.length <= 64);

// 황금사원(사용자 확인 2026-12-28): 관광객 유치는 캐릭터마다, 재활용 티켓은 계정마다 하루 1회. 한국 시간 자정 초기화, 티켓 12시간.
import { accountTaken, GOLDEN_TICKET_MS, ticketLeft } from "./homework-calc.js";
const goldenStart = Date.parse("2026-12-24T00:00:00+09:00");
const goldenEnd = Date.parse("2027-02-01T00:00:00+09:00");
assert.equal(seasonalHomework(goldenStart - 1).some((task) => task.key === "golden-temple"), false);
const golden = seasonalHomework(goldenStart).find((task) => task.key === "golden-temple");
assert.ok(golden);
assert.equal(seasonalHomework(goldenEnd - 1).some((task) => task.key === "golden-temple"), true);
assert.deepEqual(seasonalHomework(goldenEnd), []);
assert.deepEqual(golden.modes.map((mode) => [mode.key, mode.scope ?? "character"]), [["golden-temple-tour", "character"], ["golden-temple-recycle", "account"]]);
assert.equal(homeworkLevelAllowed(golden, 14), false);
assert.equal(homeworkLevelAllowed(golden, 15), true);
assert.equal(homeworkLevelAllowed({ parent: golden }, 200), true);
const got = Date.parse("2026-12-28T21:00:00+09:00");
// 같은 계정 다른 캐릭터가 오늘 받았으면 막힘, 다음 날 00시(KST)에 풀림. 어제 받은 것은 상관없음.
assert.deepEqual(accountTaken(golden.kind, [{ id: "b", checkedAt: null }, { id: "c", checkedAt: got }], got + HOUR), { id: "c", done: true, next: Date.parse("2026-12-29T00:00:00+09:00") });
assert.equal(accountTaken(golden.kind, [{ id: "c", checkedAt: got }], Date.parse("2026-12-29T00:00:00+09:00")), null);
assert.equal(accountTaken(golden.kind, [{ id: "c", checkedAt: got - 22 * HOUR }], got), null);
assert.equal(accountTaken(golden.kind, [], got), null);
// 티켓은 받은 뒤 12시간: 자정이 지나 숙제가 다시 열려도 티켓은 남아 있을 수 있다.
assert.equal(GOLDEN_TICKET_MS, 12 * HOUR);
assert.equal(ticketLeft(got, got + 3 * HOUR), 9 * HOUR);
assert.equal(ticketLeft(got, got + 12 * HOUR), 0);
assert.equal(ticketLeft(null, got), 0);
assert.equal(homeworkState(golden.kind, got, Date.parse("2026-12-29T00:00:00+09:00")).done, false);
assert.ok(ticketLeft(got, Date.parse("2026-12-29T00:00:00+09:00")) > 0);
for (const mode of golden.modes) assert.ok(mode.key.length <= 64);
console.log("golden temple: character/account daily, KST reset, 12h ticket, event window ok");
