// 숙제 알림 (2026-12-18 사용자 요청): 숙제 화면을 켜 둔 동안 끝낸 칸이 다시 열리면 알린다.
// 알림 방법(브라우저 알림·소리·화면 안내)과 미리 알림(정각·1·5·10분 전), 숙제별·캐릭터별 켜고 끄기를 고른다.
// 설정은 이 기기에만 저장한다(알림은 화면이 열려 있을 때만 울리므로 서버에 둘 필요가 없다).
// 끈 것만 적어 둔다(offTasks·offChars) — 새 숙제·새 캐릭터는 처음부터 알림이 켜져 있다.

export const ALARM_KEY = "maple-note-homework-alarm";
export const ALARM_LEADS = [0, 1, 5, 10]; // 분
// 노트북을 덮었다 여는 식으로 한참 늦게 확인한 칸은 울리지 않는다.
export const ALARM_STALE_MS = 30 * 60_000;

export function defaultAlarm() {
  return { on: false, system: true, sound: true, toast: true, lead: 0, offTasks: [], offChars: {} };
}

/** 저장된 값을 읽어 모양을 맞춘다. 깨진 값은 기본값으로. */
export function normalizeAlarm(value) {
  const base = defaultAlarm();
  if (!value || typeof value !== "object") return base;
  const list = (items) => (Array.isArray(items) ? [...new Set(items.map(String))] : []);
  const offChars = {};
  if (value.offChars && typeof value.offChars === "object") {
    for (const [task, ids] of Object.entries(value.offChars)) {
      const clean = list(ids);
      if (clean.length) offChars[task] = clean;
    }
  }
  return {
    on: value.on === true,
    system: value.system !== false,
    sound: value.sound !== false,
    toast: value.toast !== false,
    lead: ALARM_LEADS.includes(Number(value.lead)) ? Number(value.lead) : 0,
    offTasks: list(value.offTasks),
    offChars,
  };
}

export function readAlarm(storage = globalThis.localStorage) {
  try {
    return normalizeAlarm(JSON.parse(storage?.getItem(ALARM_KEY) || "null"));
  } catch {
    return defaultAlarm();
  }
}

export function writeAlarm(prefs, storage = globalThis.localStorage) {
  try {
    storage?.setItem(ALARM_KEY, JSON.stringify(normalizeAlarm(prefs)));
  } catch {
    // 기억하지 못해도 이번 방문 동안은 적용한다.
  }
}

export function taskAlarmOn(prefs, taskKey) {
  return !prefs.offTasks.includes(String(taskKey));
}

export function characterAlarmOn(prefs, taskKey, characterId) {
  return !(prefs.offChars[String(taskKey)] ?? []).includes(String(characterId));
}

/** 이 숙제(카드 key)·캐릭터 칸을 알릴지. 알림을 껐거나 방법을 하나도 안 골랐으면 false. */
export function alarmWanted(prefs, taskKey, characterId) {
  if (!prefs.on || !(prefs.system || prefs.sound || prefs.toast)) return false;
  return taskAlarmOn(prefs, taskKey) && characterAlarmOn(prefs, taskKey, characterId);
}

/** 켜고 끄기를 바꾼 새 설정(원래 값은 그대로 둔다). */
export function toggleTaskAlarm(prefs, taskKey, on) {
  const key = String(taskKey);
  const offTasks = prefs.offTasks.filter((item) => item !== key);
  if (!on) offTasks.push(key);
  return { ...prefs, offTasks };
}

export function toggleCharacterAlarm(prefs, taskKey, characterId, on) {
  const key = String(taskKey);
  const id = String(characterId);
  const list = (prefs.offChars[key] ?? []).filter((item) => item !== id);
  if (!on) list.push(id);
  const offChars = { ...prefs.offChars, [key]: list };
  if (!list.length) delete offChars[key];
  return { ...prefs, offChars };
}

export function newAlarmWatch() {
  return { watched: new Map(), fired: new Set(), seeded: false };
}

/**
 * 1초마다 부른다. cells: 지금 알릴 칸 [{ key, done, next }] (key = "캐릭터:칸", next = 다시 가능한 시각 ms).
 * - 끝낸 칸(done)은 다시 열리는 시각을 기억해 둔다. 미리 알림(leadMs)이면 그 시각 leadMs 전에 알린다.
 * - 기억해 둔 칸이 열렸으면(done → 아님, 기억한 시각이 지남) 알린다. 체크를 지워서 열린 칸은 기억한 시각이
 *   아직 오지 않았으므로 울리지 않는다.
 * - 처음 부를 때는 이미 열려 있는 칸을 알리지 않는다(화면을 연 순간 한꺼번에 울리지 않게).
 * 결과: 알릴 칸 [{ key, next, early }] (early: 미리 알림). watch 는 고쳐 쓴다.
 */
export function dueAlarms(cells, watch, now, leadMs = 0) {
  const due = [];
  const seen = new Set();
  for (const cell of cells) {
    seen.add(cell.key);
    const remembered = watch.watched.get(cell.key);
    if (cell.done && cell.next != null) {
      watch.watched.set(cell.key, cell.next);
      const id = `${cell.key}@${cell.next}`;
      const early = `${id}#early`;
      if (leadMs > 0 && now >= cell.next - leadMs && !watch.fired.has(early)) {
        watch.fired.add(early);
        // 처음 본 칸이 이미 미리 알림 구간이면(화면을 연 순간·방금 체크) 미리 알림은 건너뛰고 열릴 때 알린다.
        if (watch.seeded && remembered === cell.next && now - (cell.next - leadMs) <= ALARM_STALE_MS) {
          watch.fired.add(id);
          due.push({ key: cell.key, next: cell.next, early: true });
        }
      }
      continue;
    }
    if (remembered == null) continue;
    watch.watched.delete(cell.key);
    const id = `${cell.key}@${remembered}`;
    // 다시 열린 시각이 지났을 때만(1.5초 여유: 시계와 화면 계산이 조금 어긋나도).
    if (remembered > now + 1500 || watch.fired.has(id)) continue;
    watch.fired.add(id);
    if (watch.seeded && now - remembered <= ALARM_STALE_MS) due.push({ key: cell.key, next: remembered, early: false });
  }
  // 알림을 끈 칸·사라진 칸은 잊는다(다시 켜면 그때부터 새로 센다).
  for (const key of [...watch.watched.keys()]) if (!seen.has(key)) watch.watched.delete(key);
  watch.seeded = true;
  return due;
}

/** 알림 글: 숙제마다 한 줄 "자쿰 노말 · 단풍전사, 메이플궁수". items: [{ task, character }] */
export function alarmLines(items) {
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item.task)) groups.set(item.task, []);
    groups.get(item.task).push(item.character);
  }
  return [...groups].map(([task, names]) => `${task} · ${names.join(", ")}`);
}
