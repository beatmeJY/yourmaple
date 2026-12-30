import assert from "node:assert/strict";
import { transportRange, transportState, transportTime, transportCountdown } from "./transport-calc.js";
const at = (minute, seconds = 0) => Date.parse(`2026-10-21T12:${String(minute).padStart(2, "0")}:${String(seconds).padStart(2, "0")}+09:00`);
const labels = ["내려감 출발", "올라감 출발 대기", "올라감 출발", "내려감 출발 대기"];
for (let minute = 0; minute < 60; minute += 1) {
  for (const second of [0, 59]) {
    const now = at(minute, second);
    const { helios, ship } = transportState(now);
    assert.equal(helios.label, labels[minute % 4]);
    assert.equal(new Date(helios.upAt + 9 * 3600_000).getUTCMinutes() % 4, 2);
    assert.equal(new Date(helios.downAt + 9 * 3600_000).getUTCMinutes() % 4, 0);
    assert.ok(helios.upAt > now && helios.downAt > now && helios.changesAt > now);
    const phase = minute % 10 < 5 ? "waiting" : minute % 10 < 9 ? "boarding" : "closed";
    assert.equal(ship.phase, phase);
    assert.ok(ship.changesAt > now && ship.departsAt > now);
    assert.equal(ship.departsAt - ship.closesAt, 60_000);
    assert.equal(ship.departsAt - ship.boardingAt, 300_000);
  }
}
// 헬리오스탑 탑승 시간: 올라가는 것은 45~46분에 타서 46분 출발, 내려가는 것은 47~48분에 타서 48분 출발
const lift = transportState(at(45)).helios;
assert.equal(lift.waiting && lift.direction, "up");
assert.equal(transportRange(lift.upFrom, lift.upAt), "12:45 ~ 12:46");
assert.equal(transportRange(lift.downFrom, lift.downAt), "12:47 ~ 12:48");
assert.equal(transportRange(transportState(at(46)).helios.upFrom, transportState(at(46)).helios.upAt), "12:49 ~ 12:50", "막 떠났으면 다음 것");
for (let minute = 0; minute < 60; minute += 1) {
  const { helios } = transportState(at(minute, 30));
  const inside = [["up", helios.upFrom, helios.upAt], ["down", helios.downFrom, helios.downAt]].filter(([, from, to]) => at(minute, 30) >= from && at(minute, 30) < to);
  assert.deepEqual(inside.map(([way]) => way), helios.waiting ? [helios.direction] : [], "탑승 시간 안일 때만 탑승 가능");
}
assert.equal(transportState(at(4, 59) + 999).ship.phase, "waiting");
assert.equal(transportState(at(5)).ship.phase, "boarding");
assert.equal(transportState(at(8, 59) + 999).ship.phase, "boarding");
assert.equal(transportState(at(9)).ship.phase, "closed");
assert.equal(transportState(at(10)).ship.phase, "waiting");
assert.equal(transportTime(transportState(at(59, 59)).ship.departsAt), "13:00");
assert.equal(transportTime(transportState(Date.parse("2026-10-21T23:59:59+09:00")).ship.departsAt), "00:00");
assert.equal(transportCountdown(at(10), at(9, 59) + 1), "0:01");
assert.equal(transportCountdown(at(10), at(10)), "0:00");
assert.equal(transportState(Date.parse("2026-10-21T03:09:00Z")).ship.phase, "closed");
console.log("교통 시간표: 60분 전체·초 경계·마감·정각/자정 전환·한국 시각 검증 통과");

for (const [minute,phase,departure] of [[9,'waiting',15],[10,'boarding',15],[13,'boarding',15],[14,'closed',15],[15,'waiting',30],[59,'closed',60]]) {
 const time=Date.UTC(2026,11,7,0,minute);const ship=transportState(time,15).ship;assert.equal(ship.phase,phase);assert.equal(ship.departsAt,Date.UTC(2026,11,7,0,departure));
}
assert.throws(()=>transportState(0,12),RangeError);
