import { transportRange, transportState, transportTime, transportCountdown } from "./transport-calc.js";
import { clockOffset, onServerClockChange, serverNow, syncServerClock } from "./server-clock.js";

const elevatorIcon = `<img class="transport-icon" src="img/helios-icon.png" alt="" width="24" height="24" />`;
const shipIcon = `<img class="transport-icon transport-ship-icon" src="img/ship-icon.png" alt="" width="24" height="24" />`;

// 위젯은 한 번만 만들고, 헤더에 자리([data-transport-slot])가 있으면 그 안에 둔다(2026-10-28 사용자 요청).
// 헤더가 없는 로그인·설정 화면에서는 예전처럼 화면 오른쪽 아래에 떠 있다. 헤더를 다시 그릴 때마다 다시 부른다.
let mounted = null;

export function mountTransportWidget() {
  if (!mounted) mounted = createTransportWidget();
  const slot = document.querySelector("[data-transport-slot]");
  mounted.host.classList.toggle("is-docked", Boolean(slot));
  if (slot) slot.append(mounted.host);
  else if (mounted.host.parentElement !== document.body) document.body.append(mounted.host);
  mounted.update();
}

function createTransportWidget() {
  const host = document.createElement("aside");
  host.className = "transport-widget";
  host.setAttribute("aria-label", "메이플랜드 교통 시간표");
  host.innerHTML = `
    <section class="transport-panel ym-glass" id="transport-panel" aria-label="교통 시간표 상세" hidden>
      <header><span><small>MAPLELAND TRANSIT</small><strong>잠깐, 출발 시간!</strong></span><button type="button" data-transit-close aria-label="교통 시간표 닫기">×</button></header>
      <div class="transport-clock"><span>한국 시각</span><time data-transit-clock></time></div>
      <article class="transport-card" data-helios-card>
        <div class="transport-card-title">${elevatorIcon}<h2>헬리오스탑</h2><span data-helios-direction></span></div>
        <strong data-helios-state></strong><p><span data-helios-next></span> <b data-helios-remain></b></p>
        <div class="transport-times"><span>↑ 올라가는 거 타는 시간 <b data-helios-up></b><span data-helios-up-at></span></span><span>↓ 내려가는 거 타는 시간 <b data-helios-down></b><span data-helios-down-at></span></span></div>
      </article>
      <article class="transport-card" data-ship-card>
        <div class="transport-card-title">${shipIcon}<h2>배 시간표</h2><span data-ship-badge></span></div>
        <label class="transport-route-label">노선<select data-ship-route aria-label="배 시간표 노선"><option value="10">오르비스 ↔ 루디브리엄·리프레·아리안트 (10분 간격)</option><option value="15">엘리니아 ↔ 오르비스 (15분 간격)</option></select></label><strong data-ship-state></strong><p><span data-ship-next></span> <b data-ship-remain></b></p>
        <div class="transport-times"><span>배 타는 시간 <b data-ship-close></b><span data-ship-depart></span></span></div>
      </article>
      <p class="transport-note">끝 시각이 되면 못 타요 · <span data-transit-source>기기 시각 기준</span></p>
      <p class="transport-skew" data-transit-skew hidden></p>
    </section>
    <button class="transport-toggle" type="button" aria-controls="transport-panel" aria-expanded="false">
      <span class="transport-mini" data-mini-helios>${elevatorIcon}<span><b data-helios-mini></b><small><span data-helios-mini-next></span> <span data-helios-mini-remain></span></small></span></span><i></i><span class="transport-mini" data-mini-ship>${shipIcon}<span><b data-ship-mini></b><small><span data-ship-mini-next></span> <span data-ship-mini-remain></span></small></span></span>
    </button>`;
  document.body.append(host);
  const button = host.querySelector(".transport-toggle");
  const panel = host.querySelector(".transport-panel");
  const nodes = Object.fromEntries([...host.querySelectorAll("[data-transit-clock], [data-helios-direction], [data-helios-state], [data-helios-remain], [data-helios-next], [data-helios-up], [data-helios-down], [data-helios-up-at], [data-helios-down-at], [data-ship-badge], [data-ship-state], [data-ship-next], [data-ship-remain], [data-ship-close], [data-ship-depart], [data-helios-mini], [data-ship-mini], [data-helios-mini-next], [data-ship-mini-next], [data-helios-mini-remain], [data-ship-mini-remain]")].map((node) => [node.attributes[0].name, node]));
  const text = (key, value) => { if (nodes[key].textContent !== value) nodes[key].textContent = value; };
  let timer = 0;
  function update() {
    clearTimeout(timer);
    if (!host.isConnected) return;
    const now = serverNow();
    const { helios, ship } = transportState(now, Number(host.querySelector("[data-ship-route]").value));
    // 탑승할 수 있는 때는 "탑승 가능"(2026-10-28 사용자 요청, 이전 "탑승 중"·"대기 중")
    const shipLabel = { waiting: "출발함", boarding: "탑승 가능", closed: "탑승 마감" }[ship.phase];
    const miniHelios = helios.waiting ? "탑승 가능" : helios.direction === "up" ? "올라감" : "내려감";
    const nextUp = helios.upAt < helios.downAt;
    const nextHeliosLabel = `${nextUp ? "↑ 올라감" : "↓ 내려감"}까지`;
    const nextHeliosAt = nextUp ? helios.upAt : helios.downAt;
    text("data-transit-clock", transportTime(now));
    text("data-helios-direction", helios.direction === "up" ? "상행" : "하행");
    text("data-helios-state", miniHelios);
    text("data-helios-next", nextHeliosLabel);
    text("data-helios-remain", transportCountdown(nextHeliosAt, now));
    text("data-helios-up", transportRange(helios.upFrom, helios.upAt));
    text("data-helios-up-at", `${transportTime(helios.upAt)} 출발`);
    text("data-helios-down", transportRange(helios.downFrom, helios.downAt));
    text("data-helios-down-at", `${transportTime(helios.downAt)} 출발`);
    text("data-ship-state", shipLabel);
    text("data-ship-badge", shipLabel);
    text("data-ship-next", { waiting: "다음 탑승", boarding: "마감까지", closed: "출발까지" }[ship.phase]);
    text("data-ship-remain", transportCountdown(ship.changesAt, now));
    text("data-ship-close", transportRange(ship.boardingAt, ship.closesAt));
    text("data-ship-depart", `${transportTime(ship.departsAt)} 출발`);
    text("data-helios-mini", miniHelios);
    text("data-ship-mini", shipLabel);
    // 모바일 헤더에서는 남은 시간 숫자만 보이도록 이름과 시간을 나눠 둔다.
    text("data-helios-mini-next", nextHeliosLabel);
    text("data-helios-mini-remain", transportCountdown(nextHeliosAt, now));
    text("data-ship-mini-next", { waiting: "다음 탑승", boarding: "마감까지", closed: "출발까지" }[ship.phase]);
    text("data-ship-mini-remain", transportCountdown(ship.changesAt, now));
    host.dataset.shipPhase = ship.phase;
    host.dataset.heliosDirection = helios.direction;
    button.setAttribute("aria-label", `교통 시간표: 헬리오스탑 ${miniHelios}, 배 ${shipLabel}`);
    paintSource();
    if (!document.hidden) timer = setTimeout(update, 1000 - (now % 1000));
  }
  host.querySelector("[data-ship-route]").addEventListener("change", update);
  // 서버 시각을 받았으면 그 기준이라고 알리고, 기기 시계가 30초 넘게 어긋났으면 얼마나인지 보여 준다.
  const source = host.querySelector("[data-transit-source]");
  const skew = host.querySelector("[data-transit-skew]");
  function paintSource() {
    const value = clockOffset();
    const label = value == null ? "기기 시각 기준" : "서버 시각 기준";
    if (source.textContent !== label) source.textContent = label;
    const off = value != null && Math.abs(value) >= 30_000;
    skew.hidden = !off;
    if (off) {
      const seconds = Math.round(Math.abs(value) / 1000);
      const amount = seconds >= 60 ? `${Math.floor(seconds / 60)}분 ${seconds % 60}초` : `${seconds}초`;
      const message = `이 기기 시계가 ${amount} ${value > 0 ? "늦어서" : "빨라서"} 서버 시각으로 맞췄어요.`;
      if (skew.textContent !== message) skew.textContent = message;
    }
  }
  function setOpen(open, focusBack = false) {
    panel.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
    if (open) {
      update();
      host.querySelector("[data-transit-close]").focus({ preventScroll: true });
    }
    if (focusBack) button.focus();
  }
  button.addEventListener("click", () => setOpen(panel.hidden));
  host.querySelector("[data-transit-close]").addEventListener("click", () => setOpen(false, true));
  document.addEventListener("pointerdown", (event) => { if (!host.contains(event.target)) setOpen(false); });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !panel.hidden) setOpen(false, true); });
  document.addEventListener("visibilitychange", update);
  window.addEventListener("pageshow", update);
  window.addEventListener("pagehide", () => clearTimeout(timer));
  onServerClockChange(update);
  void syncServerClock();
  return { host, update };
}
