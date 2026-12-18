import assert from "node:assert/strict";
import { moveKey, orderTasks, reorderSubset } from "./homework-order.js";

const tasks = ["soda", "papulatus", "rift", "pianus", "zakum", "dojo"].map((key) => ({ key }));
const keys = (list) => list.map((task) => task.key);

// 저장한 순서가 없으면 기본 순서
assert.deepEqual(keys(orderTasks(tasks, [])), ["soda", "papulatus", "rift", "pianus", "zakum", "dojo"]);
assert.deepEqual(keys(orderTasks(tasks)), keys(tasks));
// 저장한 순서대로
assert.deepEqual(keys(orderTasks(tasks, ["dojo", "zakum", "pianus", "rift", "papulatus", "soda"])), ["dojo", "zakum", "pianus", "rift", "papulatus", "soda"]);
// 저장한 순서에 없는 숙제는 기본 순서의 바로 앞 숙제 뒤에(맨 앞이면 맨 앞)
assert.deepEqual(keys(orderTasks(tasks, ["dojo", "rift", "papulatus"])), ["soda", "dojo", "rift", "pianus", "zakum", "papulatus"]);
// 없어진 숙제·겹친 key 는 무시
assert.deepEqual(keys(orderTasks(tasks, ["gone", "zakum", "zakum", "soda"])), ["zakum", "dojo", "soda", "papulatus", "rift", "pianus"]);
assert.equal(orderTasks(tasks, ["zakum", "zakum"]).length, 6);
// 숫자 key(직접 추가 숙제 id)도 문자로 맞춘다
assert.deepEqual(keys(orderTasks([{ key: 12 }, { key: "a" }], ["a", "12"])), ["a", 12]);

// 탭으로 일부만 보일 때: 보이던 자리만 바뀐다
assert.deepEqual(reorderSubset(["a", "b", "c", "d", "e"], ["d", "b"]), ["a", "d", "c", "b", "e"]);
assert.deepEqual(reorderSubset(["a", "b", "c"], ["c", "b", "a"]), ["c", "b", "a"]);

// 키보드로 한 칸씩
assert.deepEqual(moveKey(["a", "b", "c"], "b", -1), ["b", "a", "c"]);
assert.deepEqual(moveKey(["a", "b", "c"], "b", 1), ["a", "c", "b"]);
assert.deepEqual(moveKey(["a", "b", "c"], "a", -1), ["a", "b", "c"]);
assert.deepEqual(moveKey(["a", "b", "c"], "c", 1), ["a", "b", "c"]);
assert.deepEqual(moveKey(["a", "b"], "x", 1), ["a", "b"]);

console.log("homework-order check ok");
