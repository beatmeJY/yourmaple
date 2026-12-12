import assert from "node:assert/strict";
import { readProfit, readMinutes, questMoney, moneyTotal, sortMoney, minutesText, mesoShort } from "./money-quest-calc.js";

assert.equal(readProfit("").value, null);
assert.equal(readProfit("1,500,000").value, 1_500_000n);
assert.equal(readProfit("50만").value, 500_000n);
assert.equal(readProfit("1억 2000만").value, 120_000_000n);
assert.equal(readProfit("3만5000").value, 35_000n);
assert.equal(readProfit("500000메소").value, 500_000n);
assert.ok(readProfit("abc").error);
assert.ok(readProfit("-5").error);
assert.ok(readProfit("1000000000000").error);

assert.equal(readMinutes("").value, null);
assert.equal(readMinutes("15").value, 15);
assert.equal(readMinutes("7.5").value, 7.5);
assert.equal(readMinutes("1:30").value, 90);
assert.equal(readMinutes("1시간30분").value, 90);
assert.equal(readMinutes("2시간").value, 120);
assert.ok(readMinutes("0").error);
assert.ok(readMinutes("7.55").error);
assert.ok(readMinutes("1441").error);

// 50만 메소·15분, 안 깬 캐릭터 3명 → 남은 150만·45분, 시간당 200만
assert.deepEqual(questMoney({ profit: 500_000n, minutes: 15, left: 3 }), { remain: 1_500_000n, remainMinutes: 45, perHour: 2_000_000n });
// 7.5분이면 시간당 = 50만 × 60 ÷ 7.5 = 400만
assert.equal(questMoney({ profit: 500_000n, minutes: 7.5, left: 0 }).perHour, 4_000_000n);
// 안 적은 칸은 null
assert.deepEqual(questMoney({ profit: null, minutes: 10, left: 2 }), { remain: null, remainMinutes: 20, perHour: null });
assert.deepEqual(questMoney({ profit: 100n, minutes: null, left: 2 }), { remain: 200n, remainMinutes: null, perHour: null });

const rows = [
  { order: 0, profit: 500_000n, minutes: 15, left: 3 },  // 시간당 200만, 남은 150만
  { order: 1, profit: 2_000_000n, minutes: 120, left: 1 }, // 시간당 100만, 남은 200만
  { order: 2, profit: null, minutes: null, left: 4 },
  { order: 3, profit: 300_000n, minutes: 5, left: 0 },    // 시간당 360만, 남은 0
];
const total = moneyTotal(rows);
assert.equal(total.remain, 3_500_000n);
assert.equal(total.minutes, 45 + 120);
assert.equal(total.slots, 8);
assert.equal(total.priced, 3);
assert.equal(total.timed, 3);
// 합계 시간당 = 350만 × 60 ÷ 165분
assert.equal(total.perHour, (3_500_000n * 600n) / 1650n);
assert.deepEqual(sortMoney(rows, "hour").map(r => r.order), [3, 0, 1, 2]);
assert.deepEqual(sortMoney(rows, "remain").map(r => r.order), [1, 0, 3, 2]);
assert.deepEqual(sortMoney(rows, "added").map(r => r.order), [0, 1, 2, 3]);

assert.equal(minutesText(45), "45분");
assert.equal(minutesText(7.5), "7.5분");
assert.equal(minutesText(90), "1시간 30분");
assert.equal(minutesText(120), "2시간");
assert.equal(mesoShort(3000n), "3,000");
assert.equal(mesoShort(500_000n), "50만");
assert.equal(mesoShort(1_235_000n), "123만 5,000");
assert.equal(mesoShort(123_450_000n), "1억 2,345만");
console.log("money-quest-calc check ok");
