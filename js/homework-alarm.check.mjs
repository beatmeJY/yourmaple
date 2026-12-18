import assert from "node:assert/strict";
import { alarmLines, alarmWanted, defaultAlarm, dueAlarms, newAlarmWatch, normalizeAlarm, readAlarm, toggleCharacterAlarm, toggleTaskAlarm, writeAlarm } from "./homework-alarm.js";

const MIN = 60_000;
const T = Date.parse("2026-12-18T12:00:00+09:00");

// 기본값·깨진 값
assert.deepEqual(normalizeAlarm(null), defaultAlarm());
assert.deepEqual(normalizeAlarm({ on: "yes", lead: 7, offTasks: "x", offChars: { a: [], b: [1, 1, "2"] } }), { ...defaultAlarm(), offChars: { b: ["1", "2"] } });
assert.equal(normalizeAlarm({ lead: 5 }).lead, 5);

// 저장·읽기
const memory = new Map();
const storage = { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
assert.deepEqual(readAlarm(storage), defaultAlarm());
writeAlarm({ ...defaultAlarm(), on: true, lead: 1 }, storage);
assert.equal(readAlarm(storage).on, true);
assert.equal(readAlarm(storage).lead, 1);
memory.set("maple-note-homework-alarm", "{broken");
assert.deepEqual(readAlarm(storage), defaultAlarm());

// 숙제별·캐릭터별 켜고 끄기
let prefs = { ...defaultAlarm(), on: true };
assert.equal(alarmWanted(prefs, "zakum", "c1"), true);
assert.equal(alarmWanted({ ...prefs, on: false }, "zakum", "c1"), false);
assert.equal(alarmWanted({ ...prefs, system: false, sound: false, toast: false }, "zakum", "c1"), false, "방법을 하나도 안 고르면 알리지 않는다");
prefs = toggleTaskAlarm(prefs, "zakum", false);
assert.equal(alarmWanted(prefs, "zakum", "c1"), false);
assert.equal(alarmWanted(prefs, "pinkbean", "c1"), true);
prefs = toggleTaskAlarm(prefs, "zakum", true);
assert.deepEqual(prefs.offTasks, []);
prefs = toggleCharacterAlarm(prefs, "zakum", "c2", false);
assert.equal(alarmWanted(prefs, "zakum", "c1"), true);
assert.equal(alarmWanted(prefs, "zakum", "c2"), false);
assert.equal(alarmWanted(prefs, "pinkbean", "c2"), true, "다른 숙제는 그대로");
prefs = toggleCharacterAlarm(prefs, "zakum", "c2", true);
assert.deepEqual(prefs.offChars, {});

// 다시 열리면 한 번 알림
{
  const watch = newAlarmWatch();
  const next = T + 10 * MIN;
  assert.deepEqual(dueAlarms([{ key: "a", done: true, next }], watch, T), []);
  assert.deepEqual(dueAlarms([{ key: "a", done: true, next }], watch, next - 1000), []);
  assert.deepEqual(dueAlarms([{ key: "a", done: false, next: null }], watch, next + 200), [{ key: "a", next, early: false }]);
  assert.deepEqual(dueAlarms([{ key: "a", done: false, next: null }], watch, next + 1200), [], "두 번 울리지 않는다");
}

// 화면을 열 때 이미 열린 칸은 울리지 않는다
{
  const watch = newAlarmWatch();
  assert.deepEqual(dueAlarms([{ key: "a", done: false, next: null }], watch, T), []);
  assert.deepEqual(dueAlarms([{ key: "a", done: false, next: null }], watch, T + 1000), []);
}

// 체크를 지워서 열린 칸은 울리지 않는다
{
  const watch = newAlarmWatch();
  dueAlarms([{ key: "a", done: true, next: T + 60 * MIN }], watch, T);
  assert.deepEqual(dueAlarms([{ key: "a", done: false, next: null }], watch, T + 1000), []);
}

// 미리 알림 5분: 5분 전에 한 번, 열릴 때는 다시 울리지 않는다
{
  const watch = newAlarmWatch();
  const next = T + 20 * MIN;
  const lead = 5 * MIN;
  assert.deepEqual(dueAlarms([{ key: "a", done: true, next }], watch, T, lead), []);
  assert.deepEqual(dueAlarms([{ key: "a", done: true, next }], watch, next - lead - 1000, lead), []);
  assert.deepEqual(dueAlarms([{ key: "a", done: true, next }], watch, next - lead, lead), [{ key: "a", next, early: true }]);
  assert.deepEqual(dueAlarms([{ key: "a", done: true, next }], watch, next - lead + 1000, lead), []);
  assert.deepEqual(dueAlarms([{ key: "a", done: false, next: null }], watch, next + 100, lead), []);
}

// 미리 알림 구간에서 화면을 열면 미리 알림은 건너뛰고 열릴 때 알린다
{
  const watch = newAlarmWatch();
  const next = T + 2 * MIN;
  assert.deepEqual(dueAlarms([{ key: "a", done: true, next }], watch, T, 5 * MIN), []);
  assert.deepEqual(dueAlarms([{ key: "a", done: true, next }], watch, T + 1000, 5 * MIN), []);
  assert.deepEqual(dueAlarms([{ key: "a", done: false, next: null }], watch, next, 5 * MIN), [{ key: "a", next, early: false }]);
}

// 잠자기처럼 한참 늦게 확인하면(30분 넘게) 울리지 않는다
{
  const watch = newAlarmWatch();
  const next = T + MIN;
  dueAlarms([{ key: "a", done: true, next }], watch, T);
  assert.deepEqual(dueAlarms([{ key: "a", done: false, next: null }], watch, next + 31 * MIN), []);
}

// 다시 끝내면 다음 주기에 또 알린다 · 알림을 끈 칸은 잊는다
{
  const watch = newAlarmWatch();
  const first = T + MIN;
  dueAlarms([{ key: "a", done: true, next: first }], watch, T);
  assert.equal(dueAlarms([{ key: "a", done: false, next: null }], watch, first).length, 1);
  const second = first + 30 * MIN;
  dueAlarms([{ key: "a", done: true, next: second }], watch, first + 1000);
  assert.equal(dueAlarms([{ key: "a", done: false, next: null }], watch, second).length, 1);
  dueAlarms([{ key: "b", done: true, next: second + MIN }], watch, second);
  dueAlarms([], watch, second + 1000);
  assert.equal(watch.watched.size, 0);
}

// 자정에 여러 칸이 한꺼번에 열리면 숙제마다 한 줄
assert.deepEqual(alarmLines([
  { task: "무릉도장", character: "가" },
  { task: "몬스터파크 1회", character: "가" },
  { task: "무릉도장", character: "나" },
]), ["무릉도장 · 가, 나", "몬스터파크 1회 · 가"]);

console.log("homework-alarm check ok");
