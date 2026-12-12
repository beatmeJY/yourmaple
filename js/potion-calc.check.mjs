import assert from "node:assert/strict";
import { perUnitText, petKeep, petPercent, petPlan, rankPotions, recoverOf, shopOf } from "./potion-calc.js";
import { POTIONS, SHOP_NPCS } from "./potion-data.js";

const red = { name: "빨간 포션", hp: 50, price: 47, myo: 47 };
const meat = { name: "짐승의 고기", hp: 100, price: 100, myo: 106 };
const laksa = { name: "락사", hp: 800, price: 850, myo: 808 };
const elixir = { name: "혼스터", hpPct: 60, hpCap: 6000, price: 6700 };
const cake = { name: "케이크", hp: 100, mp: 100, price: 304 };
const blue = { name: "파란 포션", mp: 100, price: 190, myo: 190 };

// % 물약: 최대치를 모르면 null, 알면 최대치의 %와 고정량 중 작은 쪽
assert.equal(recoverOf(elixir, "hp"), null);
assert.equal(recoverOf(elixir, "hp", { hp: 5000 }), 3000);
assert.equal(recoverOf(elixir, "hp", { hp: 10001 }), 6000);
assert.equal(recoverOf(elixir, "hp", { hp: 1234 }), 740); // 1234 × 0.6 = 740.4 → 740
assert.equal(recoverOf(elixir, "mp", { mp: 9000 }), 0);

// 묘묘는 더 쌀 때만 쓴다
const pick = (shop) => [shop.price, shop.source, shop.same];
assert.deepEqual(pick(shopOf(laksa, true)), [808, "myo", false]);
assert.deepEqual(pick(shopOf(laksa, false)), [850, "shop", false]);
assert.deepEqual(pick(shopOf(meat, true)), [100, "shop", false]);
assert.deepEqual(pick(shopOf(red, true)), [47, "shop", true]);
// 거래소 가격: 셋 중 가장 싼 곳, 같으면 상점 → 묘묘 → 거래소
assert.deepEqual(pick(shopOf(laksa, true, 700)), [700, "market", false]);
assert.deepEqual(pick(shopOf(laksa, true, 808)), [808, "myo", false]);
assert.deepEqual(pick(shopOf(laksa, false, 900)), [850, "shop", false]);
const power = { id: 2000005, name: "파워", hpPct: 100, hpCap: 99999, mpPct: 100, mpCap: 99999, market: true };
assert.deepEqual(pick(shopOf(power, true)), [null, null, false]);
assert.deepEqual(pick(shopOf(power, true, 12000)), [12000, "market", false]);

// HP 순위: 47/50 = 0.94, 100/100 = 1, 850/800 = 1.0625. 케이크(숫자로 HP·MP 둘 다)는 HP 탭에서 뺀다
let { rows, hidden } = rankPotions([meat, laksa, red, elixir, cake, blue], { tab: "hp" });
assert.deepEqual(rows.map((row) => row.potion.name), ["빨간 포션", "짐승의 고기", "락사"]);
assert.equal(hidden, 1);
// 막대: 가장 싼 것 100%, 가장 비싼 것 1%, 사이는 1당 메소 비례: 1 + 99 × (1.0625 − 1) / (1.0625 − 0.94) = 51.51…%
assert.equal(rows[0].ratio, 1);
assert.equal(rows[2].ratio, 0.01);
assert.ok(Math.abs(rows[1].ratio - (1 + (99 * 0.0625) / 0.1225) / 100) < 1e-12);
// MP 탭도 케이크는 빼고, %로 둘 다 채우는 물약은 남긴다
assert.deepEqual(rankPotions([cake, blue], { tab: "mp" }).rows.map((row) => row.potion.name), ["파란 포션"]);
const ade = { name: "에이드", hpPct: 10, hpCap: 9999, mpPct: 10, mpCap: 9999, price: 1000 };
assert.deepEqual(rankPotions([ade, meat], { tab: "hp", max: { hp: 5000 } }).rows.map((row) => row.potion.name), ["짐승의 고기", "에이드"]);
// 하나뿐이면 100%
assert.equal(rankPotions([meat], { tab: "hp" }).rows[0].ratio, 1);
assert.equal(perUnitText(rows[0].perUnit), "0.94");

({ rows } = rankPotions([meat, laksa, red], { tab: "hp", useMyo: true }));
assert.deepEqual(rows.map((row) => [row.potion.name, row.price, row.myo]), [["빨간 포션", 47, false], ["짐승의 고기", 100, false], ["락사", 808, true]]);

// 최대 HP를 적으면 % 물약도 들어간다: 6700 / 6000
({ rows, hidden } = rankPotions([elixir], { tab: "hp", max: { hp: 20000 } }));
assert.equal(hidden, 0);
assert.equal(rows[0].recover, 6000);

// 둘 다 탭: HP·MP를 모두 회복하는 것만, 합으로 나눔 304 / 200 = 1.52
({ rows } = rankPotions([meat, cake, blue], { tab: "both" }));
assert.deepEqual(rows.map((row) => row.potion.name), ["케이크"]);
assert.equal(rows[0].perUnit, 1.52);

// 같은 효율이면 같은 순위
({ rows } = rankPotions([{ name: "가", hp: 100, price: 100 }, { name: "나", hp: 200, price: 200 }, { name: "다", hp: 100, price: 150 }], { tab: "hp" }));
assert.deepEqual(rows.map((row) => row.rank), [1, 1, 3]);

// 실제 자료: 모든 항목이 회복량·가격을 가지고, 이름이 겹치지 않는다
const names = new Set();
for (const potion of POTIONS) {
  assert.ok(!names.has(potion.name), `중복 이름 ${potion.name}`);
  names.add(potion.name);
  if (potion.market) assert.ok(potion.price == null && potion.npc == null, potion.name);
  else assert.ok(Number.isInteger(potion.price) && potion.price > 0, potion.name);
  assert.ok(potion.hp || potion.mp || potion.hpPct || potion.mpPct, potion.name);
  if (potion.hpPct) assert.ok(potion.hpCap > 0, potion.name);
  if (potion.mpPct) assert.ok(potion.mpCap > 0, potion.name);
  if (!potion.market) assert.ok(potion.npc && potion.map, potion.name);
}
// 실제 자료 HP 1위는 사과(28/30 = 0.93), 다음이 빨간 포션·달걀(0.94) 공동 2위. 말레이시아 MP 음식은 묘묘에서 더 싸다
({ rows } = rankPotions(POTIONS, { tab: "hp", useMyo: true }));
assert.equal(rows[0].potion.name, "사과");
assert.deepEqual(rows.filter((row) => row.rank === 2).map((row) => row.potion.name).sort(), ["달걀", "빨간 포션"]);
({ rows } = rankPotions(POTIONS, { tab: "mp", useMyo: true }));
assert.equal(rows.find((row) => row.potion.name === "두리안").price, 6465); // 2026-12-07 묘묘 패치 값(상점 6,530보다 쌈)

// 회복량 버튼: 한 개 회복량이 기준 이상인 것만, 순위는 남은 것 기준, 막대는 거르기 전 전체 기준(그대로)
({ rows } = rankPotions([meat, laksa, red, cake], { tab: "hp", minRecover: 100 }));
assert.deepEqual(rows.map((row) => [row.potion.name, row.rank]), [["짐승의 고기", 1], ["락사", 2]]);
assert.ok(rows[0].ratio < 1); // 1위지만 거른 빨간 포션이 더 싸서 100%가 아니다
assert.equal(rows[1].ratio, 0.01);
({ rows } = rankPotions([meat, laksa], { tab: "hp", minRecover: 800 }));
assert.deepEqual(rows.map((row) => row.potion.name), ["락사"]);
// both 는 HP·MP 각각 기준 이상: 케이크 100/100 은 100 이상엔 들고 200 이상엔 빠짐
assert.equal(rankPotions([cake], { tab: "both", minRecover: 100 }).rows.length, 1);
assert.equal(rankPotions([cake], { tab: "both", minRecover: 200 }).rows.length, 0);
// % 물약은 최대치로 계산한 회복량으로 거른다: 최대 HP 5,000 → 3,000
assert.equal(rankPotions([elixir], { tab: "hp", max: { hp: 5000 }, minRecover: 4000 }).rows.length, 0);
assert.equal(rankPotions([elixir], { tab: "hp", max: { hp: 20000 }, minRecover: 5000 }).rows.length, 1);

// 가격 없는 물약(엘릭서)은 순위에서 빠지고 noPrice 로, 거래소 가격을 적으면 들어간다
let noPrice;
({ rows, noPrice } = rankPotions([power, meat], { tab: "hp", max: { hp: 10000 } }));
assert.deepEqual(rows.map((row) => row.potion.name), ["짐승의 고기"]);
assert.deepEqual(noPrice.map((potion) => potion.name), ["파워"]);
({ rows } = rankPotions([power, meat], { tab: "hp", max: { hp: 10000 }, markets: { 2000005: 5000 } }));
assert.deepEqual(rows.map((row) => [row.potion.name, row.price, row.market]), [["파워", 5000, true], ["짐승의 고기", 100, false]]); // 0.5 < 1
// 실제 자료: MP 8천 이상은 % 물약뿐(최대 MP 1만: 메이플에이드 8,000, 파워 엘릭서 10,000)
({ rows } = rankPotions(POTIONS, { tab: "mp", max: { mp: 10000 }, minRecover: 8000, markets: { 2000005: 9000 } }));
assert.deepEqual(rows.map((row) => row.potion.name).sort(), ["메이플에이드", "파워 엘릭서"]);

// 펫 세팅 %: 2.5% 단위 올림
assert.equal(petPercent(4000, 10000), 40);
assert.equal(petPercent(4100, 10000), 42.5);
assert.equal(petPercent(1, 10000), 2.5);
assert.equal(petPercent(9750, 10000), 97.5);
assert.equal(petPercent(9751, 10000), null); // 97.5% 넘으면 못 지킴
assert.equal(petPercent(5000, 0), null);

// 사용자 예시: 최대 HP 10,000, 파풀라투스 4,000 → 40%(4,000 아래면 먹음).
// 맞은 뒤 HP 1까지 떨어질 수 있다고 보고, HP 1에서 먹은 뒤 4,000에 닿아야 더 안 먹는다(한 개 3,999 이상, 두 개면 한 개 2,000 이상).
const cheese = { id: 1, name: "살살녹는 치즈", hp: 4000, price: 4500, myo: 4270 };
const bar = { id: 2, name: "쭈쭈바", hp: 2000, price: 2185, myo: 2185 };
const rice = { id: 3, name: "치킨 라이스", hp: 2200, price: 2340, myo: 2220 };
const milk = { id: 5, name: "순록의 우유", hp: 5000, price: 5600 };
const small = { id: 4, name: "주황 포션", hp: 150, price: 152 };
const petPick = (option) => option && [option.potion.name, option.count, option.cost, option.percent, option.keep, option.danger];
let plan = petPlan([cheese, bar, rice, small], { kind: "hp", target: 4000, max: { hp: 10000 } });
assert.deepEqual([plan.percent, plan.keep], [40, 4000]);
assert.deepEqual(petPick(plan.safe.fit), ["살살녹는 치즈", 1, 4500, 40, 4000, null]);
assert.deepEqual(petPick(plan.value.fit), ["쭈쭈바", 2, 4370, 40, 4000, null]);
assert.equal(plan.safe.risky, null); // 딱 맞으니 물어볼 것 없음
assert.equal(plan.value.risky, null);
// 묘묘를 켜면 치즈 4,270 — 안전 세팅이 더 쌀 수 있다(가성비 치킨 라이스 2 × 2,220 = 4,440 > 쭈쭈바 4,370)
plan = petPlan([cheese, bar, rice], { kind: "hp", target: 4000, max: { hp: 10000 }, useMyo: true });
assert.equal(plan.safe.fit.cost, 4270);
assert.equal(plan.value.fit.cost, 4370);

// 사용자 예시: 최대 HP 10,200 → 40% = 4,080. 치즈 4,000은 HP 1에서 4,001이라 한 번 더 먹음(손해).
// 37.5%(3,825)로 낮추면 한 번에 닿지만 HP 3,825~3,999에선 펫이 안 먹어 죽을 수 있다 → 아슬한 세팅으로 물어본다.
plan = petPlan([cheese, bar, rice, milk], { kind: "hp", target: 4000, max: { hp: 10200 } });
assert.deepEqual([plan.percent, plan.keep], [40, 4080]);
assert.deepEqual(petPick(plan.safe.fit), ["순록의 우유", 1, 5600, 40, 4080, null]);
assert.deepEqual(petPick(plan.safe.risky), ["살살녹는 치즈", 1, 4500, 37.5, 3825, [3825, 3999]]);
// 쭈쭈바 2개 = 4,001 < 4,080 → 딱 맞는 2개는 치킨 라이스(4,401), 쭈쭈바는 37.5%에서 아슬
assert.deepEqual(petPick(plan.value.fit), ["치킨 라이스", 2, 4680, 40, 4080, null]);
assert.deepEqual(petPick(plan.value.risky), ["쭈쭈바", 2, 4370, 37.5, 3825, [3825, 3999]]);
// 아슬한 쪽이 더 비싸면 묻지 않는다
plan = petPlan([{ ...cheese, price: 6000 }, milk], { kind: "hp", target: 4000, max: { hp: 10200 } });
assert.equal(plan.safe.risky, null);
// 딱 맞는 게 없으면 아슬한 것만
plan = petPlan([cheese], { kind: "hp", target: 4000, max: { hp: 10200 } });
assert.equal(plan.safe.fit, null);
assert.equal(plan.safe.risky.percent, 37.5);
// 낮춰도 먹은 뒤 목표에 못 닿으면(다음 피격에 죽음) 아슬한 세팅도 아님: 3,500 한 개 → 3,501 < 4,000
plan = petPlan([{ ...cheese, hp: 3500 }], { kind: "hp", target: 4000, max: { hp: 10200 } });
assert.deepEqual([plan.safe.fit, plan.safe.risky], [null, null]);
// 2개 세팅은 1개로 이미 닿는 %로는 낮추지 않는다(그건 1개 세팅)
plan = petPlan([bar], { kind: "hp", target: 4000, max: { hp: 10200 } });
assert.equal(plan.safe.risky, null);
assert.equal(plan.value.risky.keep, 3825);

// % 올림: 4,100 → 42.5% = 4,250, 쭈쭈바 2개(4,001)는 모자라 40%(4,000)로 낮추면 HP 4,000~4,099 위험
plan = petPlan([bar], { kind: "hp", target: 4100, max: { hp: 10000 } });
assert.deepEqual([plan.percent, plan.keep], [42.5, 4250]);
assert.equal(plan.value.fit, null);
assert.equal(plan.value.risky, null); // 4,001 < 4,100: 낮춰도 다음 피격에 죽을 수 있어 아슬한 세팅도 아님
// % 물약은 최대치로 회복량 계산, 거래소 가격
plan = petPlan([small, power], { kind: "hp", target: 4000, max: { hp: 10000 }, markets: { 2000005: 9000 } });
assert.deepEqual([plan.value.fit, plan.value.risky], [null, null]);
assert.deepEqual([plan.safe.fit.potion.name, plan.safe.fit.recover, plan.safe.fit.source], ["파워", 10000, "market"]);
assert.equal(petPlan([cheese], { kind: "hp", target: 9900, max: { hp: 10000 } }).percent, null);
assert.equal(petKeep(10200, 37.5), 3825);
assert.equal(petKeep(10200, 40), 4080);
assert.equal(petKeep(9999, 2.5), 250); // 249.975 → 올림

// 알케미스트(나로): 고정량만 ×1.5(소수 버림), % 물약은 그대로
assert.equal(recoverOf(red, "hp", {}, true), 75);
assert.equal(recoverOf({ hp: 333 }, "hp", {}, true), 499); // 499.5 → 499
assert.equal(recoverOf(blue, "mp", {}, true), 150);
assert.equal(recoverOf(elixir, "hp", { hp: 5000 }, true), 3000);
{
  const plain = rankPotions([red, laksa], { tab: "hp" }).rows.find((row) => row.potion === red);
  const alch = rankPotions([red, laksa], { tab: "hp", alchemist: true }).rows.find((row) => row.potion === red);
  assert.equal(alch.recover, 75);
  assert.ok(Math.abs(alch.perUnit - plain.perUnit / 1.5) < 1e-9);
  // 최소 회복량도 늘어난 값으로 거른다: 빨간 포션 75 ≥ 60
  assert.equal(rankPotions([red], { tab: "hp", minRecover: 60 }).rows.length, 0);
  assert.equal(rankPotions([red], { tab: "hp", minRecover: 60, alchemist: true }).rows.length, 1);
  // 펫 세팅: 10,000/4,000(40%, keep 4,000) — 락사 800 은 안 닿고, ×1.5 여도 1,200 이라 안 닿음 / 3,000 짜리는 ×1.5 = 4,500 으로 1개에 닿음
  const big = { id: 1, name: "큰 물약", hp: 3000, price: 1000 };
  assert.equal(petPlan([big], { kind: "hp", target: 4000, max: { hp: 10000 } }).safe.fit, null);
  assert.equal(petPlan([big], { kind: "hp", target: 4000, max: { hp: 10000 }, alchemist: true }).safe.fit.recover, 4500);
}

// 상점 물약은 모두 파는 NPC 얼굴이 있고, 얼굴 가운데가 그림 안에 있다(동그라미는 그림 밖 투명 부분까지 걸칠 수 있음)
for (const potion of POTIONS.filter((p) => p.price != null)) assert.ok(SHOP_NPCS[potion.npc], `${potion.name} 파는 NPC 얼굴 없음: ${potion.npc}`);
assert.ok(SHOP_NPCS.묘묘);
for (const [name, npc] of Object.entries(SHOP_NPCS)) {
  assert.ok(npc.cx > 0 && npc.cx < npc.w && npc.cy > 0 && npc.cy < npc.h && npc.s > 0 && npc.s <= Math.max(npc.w, npc.h), name);
}

console.log("potion-calc ok");
