import assert from "node:assert/strict";
import { playerPortals } from "./map-portals.js";

const henesys = [
  { n: "gm04", t: 1, to: 100000002 }, { n: "in03", t: 2, to: 100000002 },
  { n: "gm00", t: 1, to: 100000200 }, { n: "in01", t: 2, to: 100000200 },
  { n: "west00", t: 2, to: 100040000 },
];
assert.deepEqual(playerPortals(henesys).map(p => p.n), ["in03", "in01", "west00"], "진짜 문이 있으면 gm 포탈을 뺀다");
const lith = [{ n: "gm02", t: 1, to: 104000003 }, { n: "west00", t: 2, to: 104010000 }];
assert.deepEqual(playerPortals(lith).map(p => p.n), ["gm02", "west00"], "gm 포탈이 유일한 길이면 남긴다");
assert.deepEqual(playerPortals([{ n: "gmx", to: 1 }, { n: "in00", to: 1 }]).map(p => p.n), ["gmx", "in00"], "gm+숫자 이름만 해당");
assert.deepEqual(playerPortals(null), []);
assert.equal(playerPortals(henesys).length, 3);
assert.equal(henesys.length, 5, "원래 목록은 바꾸지 않는다");
console.log("map-portals 검사 통과");
