import { escapeHtml } from "../format.js";
import { serverNow } from "../server-clock.js";
import { transportCountdown, transportRange, transportState, transportTime } from "../transport-calc.js";

// 배 시간표·헬리오스탑: 헤더 위젯과 같은 계산(transport-calc)으로 남은 시간과 이어지는 출발 시각을 바로 보여 준다(2026-12-30).
const MINUTE = 60_000;
const SHIPS = [
  { interval: 10, name: "오르비스 ↔ 루디브리엄 · 리프레 · 아리안트", every: "10분 간격" },
  { interval: 15, name: "엘리니아 ↔ 오르비스", every: "15분 간격" },
];
const SHIP_LABEL = { waiting: "출발함", boarding: "탑승 가능", closed: "탑승 마감" };
const SHIP_NEXT = { waiting: "다음 탑승까지", boarding: "탑승 마감까지", closed: "출발까지" };

// 출발 시각만 보이면 그때 타는 건지 떠나는 건지 모르므로 "언제 타서 언제 출발"을 늘 함께 적는다(2026-12-30 사용자 요청).
function tripTable(title, trips, now) {
  return `<table class="tp-trips"><caption>${title}</caption><thead><tr><th scope="col">탈 수 있는 시간</th><th scope="col">출발</th></tr></thead><tbody>${trips
    .map(({ from, to, at }) => {
      const open = now >= from && now < to;
      return `<tr${open ? ' class="is-open"' : ""}><td><b>${transportRange(from, to)}</b>${open ? "<em>지금 타세요</em>" : ""}</td><td>${transportTime(at)}</td></tr>`;
    })
    .join("")}</tbody></table>`;
}

function shipHtml(route, now) {
  const { ship } = transportState(now, route.interval);
  // 마감된 배는 탈 수 없으므로 탈 수 있는 출발부터 네 번 보여 준다.
  const first = ship.phase === "closed" ? 1 : 0;
  const trips = [0, 1, 2, 3].map((step) => {
    const later = (first + step) * route.interval * MINUTE;
    return { from: ship.boardingAt + later, to: ship.closesAt + later, at: ship.departsAt + later };
  });
  return `<header><img src="img/ship-icon.png" alt="" width="40" height="40" /><div><h2>${escapeHtml(route.name)}</h2><small>${route.every}</small></div><span class="tp-state is-${ship.phase}">${SHIP_LABEL[ship.phase]}</span></header>
    <p class="tp-remain"><span>${SHIP_NEXT[ship.phase]}</span><strong>${transportCountdown(ship.changesAt, now)}</strong></p>
    ${tripTable("다음 배", trips, now)}`;
}

function heliosHtml(now) {
  const { helios } = transportState(now);
  const up = helios.upAt < helios.downAt;
  const state = helios.waiting ? "탑승 가능" : helios.direction === "up" ? "올라감" : "내려감";
  const trips = (from, at) => [0, 1, 2].map((step) => ({ from: from + step * 4 * MINUTE, to: at + step * 4 * MINUTE, at: at + step * 4 * MINUTE }));
  return `<header><img src="img/helios-icon.png" alt="" width="40" height="40" /><div><h2>헬리오스탑 엘리베이터</h2><small>4분 주기</small></div><span class="tp-state${helios.waiting ? " is-boarding" : ""}">${state}</span></header>
    <p class="tp-remain"><span>${up ? "↑ 올라가는" : "↓ 내려가는"} 엘리베이터 출발까지</span><strong>${transportCountdown(up ? helios.upAt : helios.downAt, now)}</strong></p>
    ${tripTable("↑ 올라가는 엘리베이터", trips(helios.upFrom, helios.upAt), now)}
    ${tripTable("↓ 내려가는 엘리베이터", trips(helios.downFrom, helios.downAt), now)}`;
}

export function render(root) {
  root.innerHTML = `<section class="tp-page">
    <header class="ym-page-head"><div><h1>배 시간표 · 헬리오스탑</h1><p>언제 타서 언제 출발하는지 보여 줘요. 한국 시각 기준이에요.</p></div><time class="ym-chip" data-tp-clock></time></header>
    <div class="tp-grid">${SHIPS.map((_, index) => `<article class="tp-card ym-glass" data-tp-ship="${index}" style="--i:${index}"></article>`).join("")}<article class="tp-card ym-glass" data-tp-helios style="--i:2"></article></div>
    <ul class="tp-notes ym-glass">
      <li>배는 출발 5분 전부터 탈 수 있고, 출발 1분 전에 마감돼요. 예: 45분부터 49분 전까지 타면 50분에 출발해요.</li>
      <li>헬리오스탑 엘리베이터는 출발 1분 전부터 탈 수 있어요. 예: 45분부터 46분 전까지 타면 46분에 올라가요.</li>
    </ul>
  </section>`;
  const clock = root.querySelector("[data-tp-clock]");
  const shipBoxes = [...root.querySelectorAll("[data-tp-ship]")];
  const heliosBox = root.querySelector("[data-tp-helios]");
  let timer = 0;
  // 화면을 떠나면(root 가 문서에서 빠지면) 저절로 멈춘다.
  function update() {
    clearTimeout(timer);
    if (!root.isConnected) return;
    const now = serverNow();
    clock.textContent = `지금 ${transportTime(now)}`;
    shipBoxes.forEach((box, index) => { box.innerHTML = shipHtml(SHIPS[index], now); });
    heliosBox.innerHTML = heliosHtml(now);
    timer = setTimeout(update, 1000 - (now % 1000));
  }
  update();
}
