// 화면을 옮길 때의 스크롤(2026-12-30 사용자 요청): 메뉴·링크로 새 화면을 열면 맨 위부터, 뒤로·앞으로·새로고침이면 보던 위치로.
// 목록은 자료를 받은 뒤에야 길어지므로, 되돌릴 위치만큼 길어질 때까지 잠깐 기다린다. 그사이 사용자가 움직이면 그만둔다.
// 위치는 방문 기록 한 칸(history.state.ymKey)마다 기억한다. 화면들이 쓰는 replaceState(history.state, …)는 이 값을 그대로 둔다.

const STORE = "ym-scroll";
const LIMIT = 40;
const WAIT_MS = 4000;

let positions = new Map();
let restoring = 0;
let fromHistory = true; // 처음 열거나 새로고침한 화면도 기억한 위치가 있으면 되돌린다.

/** 오래된 위치부터 버리고 최근 것만 남긴다. */
export function keepRecent(map, limit = LIMIT) {
  return new Map([...map].slice(-limit));
}

function entryKey() {
  const known = history.state?.ymKey;
  if (known) return known;
  const key = Math.random().toString(36).slice(2, 10);
  history.replaceState({ ...(history.state ?? {}), ymKey: key }, "");
  return key;
}

function remember() {
  if (restoring) return;
  const key = entryKey();
  positions.delete(key);
  positions.set(key, Math.round(window.scrollY));
}

function stopRestoring() {
  clearInterval(restoring);
  restoring = 0;
}

/** 주소를 새로 쌓기(pushState) 직전에 부른다. */
export function rememberScroll() {
  stopRestoring();
  remember();
}

/** 새 화면의 빈 칸이 붙은 직후 부른다. */
export function applyScroll() {
  stopRestoring();
  const target = fromHistory ? positions.get(entryKey()) ?? 0 : 0;
  if (!target) {
    window.scrollTo({ top: 0, behavior: "instant" });
    return;
  }
  const started = Date.now();
  restoring = setInterval(() => {
    const room = document.documentElement.scrollHeight - window.innerHeight;
    if (room < target && Date.now() - started < WAIT_MS) return;
    window.scrollTo({ top: target, behavior: "instant" });
    stopRestoring();
  }, 50);
}

export function mountScrollMemory() {
  history.scrollRestoration = "manual";
  try {
    positions = new Map(JSON.parse(sessionStorage.getItem(STORE) || "[]"));
  } catch {
    positions = new Map();
  }
  window.addEventListener("scroll", remember, { passive: true });
  // navigatePath 가 알리는 popstate 는 직접 만든 것(isTrusted false)이라 새 화면으로 본다.
  window.addEventListener("popstate", (event) => { fromHistory = event.isTrusted; });
  for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) window.addEventListener(type, stopRestoring, { passive: true });
  window.addEventListener("pagehide", () => {
    try {
      sessionStorage.setItem(STORE, JSON.stringify([...keepRecent(positions)]));
    } catch {
      // 기억하지 못하면 새로고침 뒤 맨 위부터 본다.
    }
  });
}
