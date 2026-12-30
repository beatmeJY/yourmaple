import assert from "node:assert/strict";
import { buyPoints, cashForMeso, cashMesoPer10k, exchangeWonPer1m, mesoForCash, mesoShort, pointsToWon, sellMeso } from "./meso-point-calc.js";

// 기준: 1만 포인트 = 1,400 월드코인 × 7.5원 = 10,500원
assert.equal(pointsToWon(10000n), 10500n);
assert.equal(pointsToWon(5000n), 5250n);
assert.equal(pointsToWon(1n), 2n); // 1.05원 → 올림

const rates = { exchange: 30000000n, cash: 300n };
// 캐시템 살 때: 고순돌 900포인트, 1만 포인트 = 3,000만, 100만 = 290원
// 충전 945원 / 메소 900×3000 = 270만 → 2.7×290 = 783원 / 945÷290×100만 = 3,258,620(내림)
assert.deepEqual(buyPoints(900n, { exchange: 30000000n, cash: 290n }), { won: 945n, meso: 2700000n, mesoWon: 783n, cashMeso: 3258620n, saving: 162n, left: 558620n });
// 메소 현금 시세가 비싸면(400원) 직접 충전이 이득: 2.7×400 = 1,080원, 945원으로는 2,362,500 메소라 모자란다
assert.deepEqual(buyPoints(900n, { exchange: 30000000n, cash: 400n }), { won: 945n, meso: 2700000n, mesoWon: 1080n, cashMeso: 2362500n, saving: -135n, left: -337500n });
// 두 시세가 같은 값(3,000만 = 100만당 350원)이면 차이 없음
assert.equal(buyPoints(900n, { exchange: 30000000n, cash: 350n }).saving, 0n);
// 시세 하나만 있으면 그쪽만
assert.deepEqual(buyPoints(5000n, { exchange: 30000000n }), { won: 5250n, meso: 15000000n, mesoWon: null, cashMeso: null, saving: null, left: null });
assert.deepEqual(buyPoints(5000n, { cash: 300n }), { won: 5250n, meso: null, mesoWon: null, cashMeso: 17500000n, saving: null, left: null });

// 메소 팔 때: 1억 ÷ 3,000 = 33,333포인트(내림) → 충전 값 34,999원(34,999.65 내림) / 현금 1억 × 290 ÷ 100만 = 29,000원
assert.deepEqual(sellMeso(100000000n, { exchange: 30000000n, cash: 290n }), { points: 33333n, pointWon: 34999n, viaCash: 29000n });
assert.deepEqual(sellMeso(100000000n, { cash: 290n }), { points: null, pointWon: null, viaCash: 29000n });

// 서로 다른 단위로 바꿔 보기: 교환 3,000만 = 100만당 350원, 현금 300원 = 1만 포인트(10,500원)당 3,500만
assert.equal(exchangeWonPer1m(30000000n), 350);
assert.equal(exchangeWonPer1m(32000000n), 328.1); // 10,500 × 100만 ÷ 3,200만 = 328.125
assert.equal(cashMesoPer10k(300n), 35000000n);
assert.equal(exchangeWonPer1m(null), null);

// 1억 메소에 드는 현금: 현금 거래 1억 × 300 ÷ 100만 = 30,000원
// 포인트로: 1억 × 1만 ÷ 3,000만 = 33,333.3… → 33,334포인트, × 1.05 = 35,000.7 → 35,001원(올림)
assert.deepEqual(cashForMeso(100000000n, rates), { viaCash: 30000n, viaPoint: 35001n, points: 33334n });
// 나누어떨어지지 않는 현금 거래도 올림: 123,457 × 300 ÷ 100만 = 37.04 → 38원
assert.equal(cashForMeso(123457n, rates).viaCash, 38n);

// 10,000원으로 얻는 메소: 현금 거래 1만 × 100만 ÷ 300 = 33,333,333(내림)
// 포인트로: 1만 ÷ 1.05 = 9,523포인트(내림) × 3,000만 ÷ 1만 = 28,569,000
assert.deepEqual(mesoForCash(10000n, rates), { viaCash: 33333333n, viaPoint: 28569000n, points: 9523n });

// 짧은 메소 표시
assert.equal(mesoShort(17500000n), "1,750만");
assert.equal(mesoShort(125000000n), "1억 2,500만");
assert.equal(mesoShort(100000000n), "1억");
assert.equal(mesoShort(3000n), "3,000");
assert.equal(mesoShort(0n), "0");
assert.equal(mesoShort(-2500000n), "−250만");
assert.equal(mesoShort(null), "-");

console.log("meso-point-calc ok");
