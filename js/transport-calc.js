// 사용자 시간표: 한국 시각 기준. 현재 시각(위젯은 서버 시각에 맞춘 serverNow)을 받아 매번 계산한다.
const MINUTE = 60_000;
const HELIOS = [
  { direction: "down", label: "내려감 출발", waiting: false },
  { direction: "up", label: "올라감 출발 대기", waiting: true },
  { direction: "up", label: "올라감 출발", waiting: false },
  { direction: "down", label: "내려감 출발 대기", waiting: true },
];

export function transportState(now = Date.now(), shipInterval = 10) {
  if (![10, 15].includes(shipInterval)) throw new RangeError("지원하지 않는 배 출발 간격");
  const SHIP_CYCLE = shipInterval * MINUTE;
  const minute = Math.floor(now / MINUTE);
  const remainder = ((minute % 4) + 4) % 4;
  const minuteStart = minute * MINUTE;
  const cycleStart = Math.floor(now / SHIP_CYCLE) * SHIP_CYCLE;
  const boardingAt = cycleStart + (shipInterval - 5) * MINUTE;
  const closesAt = cycleStart + (shipInterval - 1) * MINUTE;
  const departsAt = cycleStart + SHIP_CYCLE;
  const upAt = minuteStart + (((2 - remainder + 4) % 4) || 4) * MINUTE;
  const downAt = minuteStart + (((4 - remainder) % 4) || 4) * MINUTE;
  const phase = now < boardingAt ? "waiting" : now < closesAt ? "boarding" : "closed";
  return {
    helios: {
      ...HELIOS[remainder], remainder, changesAt: minuteStart + MINUTE,
      // 엘리베이터는 출발 1분 전(출발 대기)부터 출발할 때까지 탄다.
      upAt, downAt, upFrom: upAt - MINUTE, downFrom: downAt - MINUTE,
    },
    ship: { phase, boardingAt, closesAt, departsAt, changesAt: phase === "waiting" ? boardingAt : phase === "boarding" ? closesAt : departsAt },
  };
}

const seoulClock = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hourCycle: "h23", hour: "2-digit", minute: "2-digit" });
export function transportTime(timestamp) {
  return seoulClock.format(timestamp);
}

/** 탈 수 있는 시간: 19:45 ~ 19:46. 끝 시각이 되면 더는 못 탄다. */
export function transportRange(from, to) {
  return `${transportTime(from)} ~ ${transportTime(to)}`;
}

export function transportCountdown(target, now = Date.now()) {
  const seconds = Math.max(0, Math.ceil((target - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
