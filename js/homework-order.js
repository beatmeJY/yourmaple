// 숙제표 순서 (2026-12-18 사용자 요청): 사용자가 끌어다 놓은 순서를 계정에 저장한다(homework_prefs.task_order, sql/121).
// 저장한 순서에 없는 숙제(새로 추가한 숙제·새 이벤트)는 기본 순서에서 바로 앞에 있던 숙제 뒤에 끼운다.

/** tasks: 기본 순서의 숙제 [{ key }], order: 저장한 key 순서. 결과: 새 배열. */
export function orderTasks(tasks, order = []) {
  const rank = new Map();
  for (const key of order ?? []) if (!rank.has(String(key))) rank.set(String(key), rank.size);
  const known = tasks.filter((task) => rank.has(String(task.key))).sort((a, b) => rank.get(String(a.key)) - rank.get(String(b.key)));
  const result = [...known];
  let previous = null; // 기본 순서에서 바로 앞 숙제
  for (const task of tasks) {
    if (!rank.has(String(task.key))) {
      const at = previous ? result.indexOf(previous) + 1 : 0;
      result.splice(at, 0, task);
    }
    previous = task;
  }
  return result;
}

/**
 * 탭으로 일부만 보이는 상태에서 순서를 바꿨을 때: 전체 순서(full)에서 보이던 숙제 자리에
 * 새 순서(visible)를 차례로 넣는다. 보이지 않던 숙제 자리는 그대로.
 */
export function reorderSubset(full, visible) {
  const shown = new Set(visible.map(String));
  const queue = visible.map(String);
  return full.map(String).map((key) => (shown.has(key) ? queue.shift() : key));
}

/** key 하나를 step(−1 앞, +1 뒤)만큼 옮긴 새 순서. 끝이면 그대로. */
export function moveKey(keys, key, step) {
  const list = keys.map(String);
  const from = list.indexOf(String(key));
  const to = from + step;
  if (from < 0 || to < 0 || to >= list.length) return list;
  list.splice(from, 1);
  list.splice(to, 0, String(key));
  return list;
}
