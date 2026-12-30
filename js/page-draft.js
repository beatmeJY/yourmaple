// 저장하지 않고 다른 메뉴로 갔을 때 쓰던 내용(2026-12-30 사용자 요청: 메모·거래·무릉).
// 화면을 떠날 때 한 번 모아 이 탭(sessionStorage)에만 두고, 그 화면을 다시 열면 되살린다. 저장했거나 비웠으면 지워진다.
// 로그인하러 갈 때 맡기는 값(session.js requireLogin·takeDraft)과는 따로다.
import { currentSession } from "./session.js";

const PREFIX = "ym-page-draft:";
let active = null;

const keyOf = (route) => `${PREFIX}${route}:${currentSession()?.user?.id ?? "guest"}`;

function store({ key, collect }) {
  try {
    const data = collect();
    if (data == null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(data));
  } catch {
    // 저장 공간이 막혀 있으면 예전처럼 화면을 떠날 때 사라진다.
  }
}

/** 화면을 열 때 읽는다. 없으면 null. */
export function readPageDraft(route) {
  try {
    return JSON.parse(sessionStorage.getItem(keyOf(route)) || "null");
  } catch {
    return null;
  }
}

/** 자료를 다 불러오고 되살린 뒤에 등록한다. collect: 저장하지 않은 내용(없으면 null). */
export function keepPageDraft(route, collect) {
  active = { key: keyOf(route), collect };
}

/** 라우터가 화면을 바꾸기 직전에 부른다. */
export function leavePage() {
  if (!active) return;
  store(active);
  active = null;
}

if (typeof window !== "undefined") {
  // 새로고침·탭 닫기, 휴대폰에서 다른 앱으로 넘어갈 때
  window.addEventListener("pagehide", () => { if (active) store(active); });
  document.addEventListener("visibilitychange", () => { if (document.hidden && active) store(active); });
}
