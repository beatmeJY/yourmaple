import assert from "node:assert/strict";
import { buildOf, claimReload, isMixedBuild } from "./page-loader.js";

assert.equal(buildOf("https://yourmaple.kr/js/router.js?v=71b3fc2"), "71b3fc2");
assert.equal(buildOf("http://127.0.0.1:5500/js/router.js"), "");

assert.equal(isMixedBuild("aaa", { BUILD: "bbb" }), true);
assert.equal(isMixedBuild("aaa", { BUILD: "aaa" }), false);
assert.equal(isMixedBuild("", {}), false, "로컬은 버전이 없다");
assert.equal(isMixedBuild("aaa", {}), false);

const memory = new Map();
const storage = { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
assert.equal(claimReload(storage, "aaa", "bbb"), true);
assert.equal(claimReload(storage, "aaa", "bbb"), false, "같은 버전 사이에서는 한 번만");
assert.equal(claimReload(storage, "bbb", "ccc"), true, "다음 배포에는 다시");
assert.equal(claimReload({ getItem() { throw new Error("막힘"); } }, "aaa", "bbb"), false);
console.log("page-loader check: ok");
