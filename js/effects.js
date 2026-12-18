// 게임 같은 연출: 파티클, 성공 오버레이, 효과음.
// 화면 어디서든 import 해서 쓴다. 파티클·오버레이는 reduced-motion이면 끄고, 효과음은 헤더 토글로 끈다.
import { GAME_SOUND_URLS, decodeGameSound } from "./game-sound.js";

const SOUND_KEY = "maple-note-sound";
const quiet = window.matchMedia("(prefers-reduced-motion: reduce)");

export const BURST_COLORS = {
  success: ["#8ff0c4", "#ffe28a", "#ffffff"],
  low: ["#9fe3ff", "#d8f4ff", "#6fc6f0"],
  mid: ["#c9a6ff", "#efe2ff", "#9b7bff", "#ffffff"],
  gold: ["#ffe28a", "#fff6d0", "#ffb347", "#ff8a5c", "#ffffff"],
  warm: ["#ff9a6b", "#c9a6ff", "#ffffff"],
};

// 시안의 카드 색 5가지(hue). DB에 색 컬럼이 없는 메모·링크는 분류 이름마다 하나로 고정한다.
export const PALETTE_HUES = [295, 25, 150, 210, 85];

export function paletteHue(name) {
  if (!name) return PALETTE_HUES[0];
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return PALETTE_HUES[hash % PALETTE_HUES.length];
}

// ── 효과음 ───────────────────────────────────────────────────────────────

// [주파수, 시작(초), 길이(초), 파형, 음량]
const SOUNDS = {
  entrance: [[98, 0, 0.9, "triangle", 0.12], [147, 0.1, 0.9, "triangle", 0.09], [196, 0.22, 0.8, "triangle", 0.1], [294, 0.4, 0.9, "triangle", 0.1], [392, 0.55, 0.9, "triangle", 0.08]],
  tick: [[1320, 0, 0.06, "sine", 0.05]],
  // 맵 포탈 이동(게임 소리를 못 받을 때 대신): 위로 올라가는 세 음
  portalWarp: [[392, 0, 0.18, "sine", 0.08], [587, 0.06, 0.2, "sine", 0.07], [880, 0.12, 0.26, "sine", 0.06]],
  // 혼돈의 주문서 기본 성공음과 옵션 결과에 따른 추가 효과음.
  chaosOk: [[784, 0, 0.06, "triangle", 0.1], [988, 0.05, 0.06, "triangle", 0.1], [1175, 0.1, 0.06, "triangle", 0.1], [1568, 0.15, 0.24, "triangle", 0.1]],
  // 두 번 튀는 리듬으로 올라가고, 장화음과 벨 소리로 마무리한다.
  chaosBonus: [
    [523, 0, 0.11, "triangle", 0.12], [784, 0, 0.09, "sine", 0.06],
    [659, 0.075, 0.095, "triangle", 0.1], [784, 0.15, 0.12, "triangle", 0.12],
    [1047, 0.23, 0.13, "triangle", 0.13], [1319, 0.295, 0.12, "triangle", 0.1],
    [523, 0.37, 0.32, "triangle", 0.11], [659, 0.37, 0.27, "sine", 0.085],
    [784, 0.37, 0.29, "sine", 0.085], [1568, 0.37, 0.32, "triangle", 0.12],
    [2093, 0.46, 0.24, "sine", 0.065], [2637, 0.52, 0.2, "sine", 0.042],
  ],
  // 떨어짐에는 혼돈의 주문서에서 이전에 쓰던 두 음의 실패음을 쓴다.
  chaosDown: [[247, 0, 0.12, "triangle", 0.1], [175, 0.1, 0.28, "triangle", 0.1]],
  // 음이 한 계단씩 내려가고 마지막 음만 길게 사라진다.
  chaosFail: [
    [440, 0, 0.15, "triangle", 0.085], [392, 0.115, 0.18, "triangle", 0.08],
    [330, 0.245, 0.36, "triangle", 0.09], [220, 0.245, 0.4, "sine", 0.055],
  ],
  check: [[660, 0, 0.12, "triangle", 0.12], [990, 0.07, 0.2, "triangle", 0.12]],
  uncheck: [[440, 0, 0.12, "sine", 0.07]],
  low: [[600, 0, 0.16, "triangle", 0.11]],
  mid: [[523, 0, 0.12, "triangle", 0.12], [784, 0.08, 0.24, "triangle", 0.12]],
  high: [[523, 0, 0.14, "square", 0.05], [659, 0.1, 0.14, "square", 0.05], [784, 0.2, 0.14, "square", 0.05], [1047, 0.3, 0.5, "square", 0.06]],
  fail: [[220, 0, 0.22, "sawtooth", 0.05], [150, 0.1, 0.3, "sawtooth", 0.05]],
  fanfare: [[392, 0, 0.16, "triangle", 0.13], [523, 0.12, 0.16, "triangle", 0.13], [659, 0.24, 0.16, "triangle", 0.13], [784, 0.36, 0.6, "triangle", 0.15]],
  // 보석을 주운 듯 높은 음이 빠르게 반짝이며 올라간다. 피아누스의 비늘 받기에 쓴다(2026-10-21 조각과 맞바꿈).
  gem: [[1568, 0, 0.16, "sine", 0.07], [2093, 0.05, 0.18, "sine", 0.06], [2637, 0.1, 0.22, "sine", 0.055], [3136, 0.16, 0.32, "sine", 0.045], [4186, 0.22, 0.45, "sine", 0.035], [2637, 0.3, 0.5, "triangle", 0.02]],
  // 차원의 균열 조각 받기: 마법 구슬 "띠링~"(2026-10-21 사용자 선택, 후보 2번 원래 길이 약 0.9초 — 길게 한 버전은 별로라 되돌림).
  // 두 음이 올라가며 위에 작은 반짝임.
  // 숙제 알림: 맑은 종소리 두 번(2026-12-18).
  alarm: [[1175, 0, 0.42, "sine", 0.13], [2350, 0, 0.3, "sine", 0.035], [1568, 0.36, 0.55, "sine", 0.12], [3136, 0.36, 0.4, "sine", 0.03], [1175, 0.95, 0.42, "sine", 0.11], [1568, 1.3, 0.7, "sine", 0.1]],
  orb: [[988, 0, 0.5, "sine", 0.07], [1480, 0.09, 0.8, "sine", 0.075], [2960, 0.09, 0.3, "sine", 0.015], [4440, 0.15, 0.25, "sine", 0.012], [5920, 0.2, 0.2, "sine", 0.008]],
};

let audio = null;

export function isSoundOn() {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundOn(on) {
  try {
    localStorage.setItem(SOUND_KEY, on ? "on" : "off");
  } catch {
    // 저장이 막힌 브라우저에서는 이번 방문 동안만 기본값을 쓴다.
  }
}

function audioContext() {
  // 브라우저는 사용자 동작 뒤에만 소리를 허용하므로 처음 소리를 낼 때 만든다.
  audio ??= new (window.AudioContext || window.webkitAudioContext)();
  if (audio.state === "suspended") audio.resume();
  return audio;
}

// delay(초)만큼 늦게 시작한다(게임 소리 위에 겹쳐 강조할 때).
// force: 효과음을 꺼 두어도 낸다(사용자가 따로 켠 숙제 알림 소리).
export function sfx(name, delay = 0, { force = false } = {}) {
  const notes = SOUNDS[name];
  if (!notes || (!force && !isSoundOn())) return;
  try {
    const context = audioContext();
    const start = context.currentTime + delay;
    for (const [frequency, at, duration, type, volume] of notes) {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, start + at);
      gain.gain.setValueAtTime(0.0001, start + at);
      gain.gain.exponentialRampToValueAtTime(volume, start + at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + at + duration);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start + at);
      oscillator.stop(start + at + duration + 0.05);
    }
  } catch {
    // 소리를 낼 수 없는 환경이면 조용히 넘어간다.
  }
}

// ── 게임 소리 ────────────────────────────────────────────────────────────
// 주문서 성공·실패음은 공개 게임 데이터 서버(도감 그림과 같은 곳)에서 받아 쓴다(2026-11-23 사용자 요청, js/game-sound.js).
// 게임 소리 파일은 저장소에 넣지 않는다. 받지 못하면(차단·오프라인) 합성음(fallback)을 낸다.
const sampleLoads = new Map();
const sampleBuffers = new Map();
let sampleSource = null;

/** 화면을 열 때 미리 받아 둔다. 사용자 동작 전이라 소리 장치 대신 오프라인 장치로 풀어 둔다. */
export function preloadSounds(names = Object.keys(GAME_SOUND_URLS)) {
  for (const name of names) {
    if (!GAME_SOUND_URLS[name] || sampleLoads.has(name)) continue;
    sampleLoads.set(name, (async () => {
      try {
        const response = await fetch(GAME_SOUND_URLS[name], { referrerPolicy: "no-referrer" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
        const buffer = await new Offline(1, 1, 22050).decodeAudioData(decodeGameSound(data.value));
        sampleBuffers.set(name, buffer);
      } catch {
        // 못 받으면 합성음으로 대신한다. 다음 화면에서 다시 시도할 수 있게 비운다.
        sampleLoads.delete(name);
      }
    })());
  }
}

/** 게임 소리를 낸다. 앞에서 내던 게임 소리는 끊는다(연달아 바를 때 쌓이지 않게). 아직 못 받았으면 fallback 합성음. */
export function playSound(name, fallback) {
  if (!isSoundOn()) return;
  const buffer = sampleBuffers.get(name);
  if (!buffer) { if (fallback) sfx(fallback); return; }
  try {
    const context = audioContext();
    try { sampleSource?.stop(); } catch { /* 이미 끝난 소리 */ }
    const source = context.createBufferSource();
    const gain = context.createGain();
    gain.gain.value = 0.55;
    source.buffer = buffer;
    source.connect(gain).connect(context.destination);
    source.start();
    sampleSource = source;
  } catch {
    if (fallback) sfx(fallback);
  }
}

// ── 파티클 ───────────────────────────────────────────────────────────────

let canvas = null;
let context = null;
let particles = [];
let frame = 0;
let ratio = 1;

function ensureCanvas() {
  if (canvas?.isConnected) return;
  canvas = document.createElement("canvas");
  canvas.className = "fx-canvas";
  canvas.setAttribute("aria-hidden", "true");
  document.body.append(canvas);
  context = canvas.getContext("2d");
}

function fitCanvas() {
  ratio = window.devicePixelRatio || 1;
  const width = Math.round(window.innerWidth * ratio);
  const height = Math.round(window.innerHeight * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
}

function drawStar(particle) {
  const size = particle.size * 2;
  context.save();
  context.translate(particle.x, particle.y);
  context.rotate(particle.rotation);
  context.moveTo(0, -size);
  context.quadraticCurveTo(0, 0, size, 0);
  context.quadraticCurveTo(0, 0, 0, size);
  context.quadraticCurveTo(0, 0, -size, 0);
  context.quadraticCurveTo(0, 0, 0, -size);
  context.fill();
  context.restore();
}

function loop() {
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.globalCompositeOperation = "lighter";
  particles = particles.filter((particle) => particle.life > 0);
  for (const particle of particles) {
    particle.x += particle.vx;
    particle.y += particle.vy;
    particle.vy += 0.11; // 중력
    particle.vx *= 0.985;
    particle.life -= particle.decay;
    particle.rotation += 0.08;
    context.globalAlpha = Math.max(particle.life, 0);
    context.fillStyle = particle.color;
    context.beginPath();
    if (particle.star) drawStar(particle);
    else {
      context.arc(particle.x, particle.y, particle.size * 0.6, 0, Math.PI * 2);
      context.fill();
    }
  }
  frame = particles.length ? requestAnimationFrame(loop) : 0;
  if (!frame) context.clearRect(0, 0, canvas.width, canvas.height);
}

/** 화면 좌표(x, y)에서 파티클을 터뜨린다. power가 클수록 멀리, 크게 퍼진다. */
export function burst(x, y, colors = BURST_COLORS.success, count = 22, power = 1) {
  if (quiet.matches) return;
  ensureCanvas();
  fitCanvas();
  for (let index = 0; index < count; index += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = (1.4 + Math.random() * 4) * power;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 1.6 * power,
      life: 1,
      decay: 0.012 + Math.random() * 0.018,
      size: 2 + Math.random() * 3.5 * Math.min(power, 1.6),
      color: colors[index % colors.length],
      star: Math.random() < 0.5,
      rotation: Math.random() * 6,
    });
  }
  if (!frame) frame = requestAnimationFrame(loop);
}

/** 요소 가운데 또는 클릭 위치에서 터뜨린다. */
export function burstAt(target, colors, count, power) {
  if (!target) return;
  if ("clientX" in target && (target.clientX || target.clientY)) {
    burst(target.clientX, target.clientY, colors, count, power);
    return;
  }
  // 키보드로 누른 클릭은 좌표가 0이므로 이벤트가 일어난 요소 가운데에서 터뜨린다.
  const element = target instanceof Element ? target : target.target;
  if (!(element instanceof Element)) return;
  const rect = element.getBoundingClientRect();
  burst(rect.left + rect.width / 2, rect.top + rect.height / 2, colors, count, power);
}

// ── 성공 오버레이 ─────────────────────────────────────────────────────────

let celebrateTimer = 0;

/** "상급 획득!" 같은 큰 성공 연출. 2.3초 뒤 사라지며 화면 조작을 막지 않는다. */
export function celebrate(title, subtitle = "") {
  clearTimeout(celebrateTimer);
  document.querySelector(".fx-celebrate")?.remove();
  const overlay = document.createElement("div");
  overlay.className = "fx-celebrate";
  overlay.setAttribute("role", "status");
  overlay.innerHTML = `<div class="fx-celebrate-body"><i class="fx-ring"></i><i class="fx-ring is-late"></i><div class="fx-celebrate-text"><strong></strong><span></span></div></div>`;
  overlay.querySelector("strong").textContent = title;
  overlay.querySelector("span").textContent = subtitle;
  document.body.append(overlay);
  sfx("fanfare");
  const x = window.innerWidth / 2;
  const y = window.innerHeight / 2;
  burst(x, y, BURST_COLORS.gold, 90, 2.2);
  setTimeout(() => burst(x, y, BURST_COLORS.warm, 50, 1.6), 180);
  celebrateTimer = setTimeout(() => {
    overlay.classList.add("is-leaving");
    setTimeout(() => overlay.remove(), 300);
  }, 2300);
}

// 보스 입장: 조작을 가리지 않는 보스별 문양·초상·저음 팡파르.
let entranceTimer = 0;
// verb·label·sound 로 문구와 소리를 바꿀 수 있다(피아누스: 비늘 받기, 소리는 체크 때 이미 냄 → null). duration: 떠 있는 시간(ms).
export function enterBoss(name, characterName, art, key, { verb = "입장했습니다", label = "BOSS ENCOUNTER", sound = "entrance", duration = 2600 } = {}) {
  clearTimeout(entranceTimer);
  // 연달아 누르면 앞 연출은 부드럽게 사라지게 두고 새 연출을 띄운다(2026-10-21 사용자 요청).
  for (const previous of document.querySelectorAll(".fx-boss-entry:not(.is-leaving)")) {
    previous.classList.add("is-leaving");
    setTimeout(() => previous.remove(), 350);
  }
  const overlay = document.createElement("div");
  overlay.className = "fx-boss-entry";
  overlay.dataset.boss = key;
  overlay.setAttribute("role", "status");
  overlay.innerHTML = `<div class="fx-boss-stage"><i class="fx-boss-seal" aria-hidden="true"></i><img alt="" /><small></small><strong></strong><span></span><b></b></div>`;
  overlay.querySelector("small").textContent = label;
  overlay.querySelector("b").textContent = verb;
  overlay.querySelector("img").src = art;
  overlay.querySelector("strong").textContent = name;
  overlay.querySelector("span").textContent = characterName;
  document.body.append(overlay);
  if (sound) sfx(sound);
  entranceTimer = setTimeout(() => {
    overlay.classList.add("is-leaving");
    setTimeout(() => overlay.remove(), 350);
  }, duration);
}
