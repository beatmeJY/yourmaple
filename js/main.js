import { cancelPendingDeletion, loadPendingDeletion, openAccountDialog, renderDeletionScreen } from "./account.js";
import { signOut, startAuth, translateAuthError } from "./auth.js";
import { closeLinkPanel, isLinkPanelOpen, openLinkPanel } from "./link-panel.js";
import { renderLogin, renderSetup } from "./pages/login.js";
import { followRoute, getRouteId, navigate, navigatePath, normalizeRoute, renderCrumb, renderNav, renderRoute, toggleNavCategory } from "./router.js";
import { routes, setAdminMode } from "./routes.js";
import { cancelLogin, currentSession, isLoggedIn, onLoginRequest, pendingReason, rememberNext, setSession, takeNext } from "./session.js";
import { isSoundOn, setSoundOn, sfx } from "./effects.js";
import { mountFeatureSearch } from "./feature-search.js";
import { mountProfile } from "./profile.js";
import { mountScrollMemory } from "./scroll-memory.js";
import { clearToasts, notify } from "./toast.js";
import { applyDarkTheme, applyNavPreference, isDesktopNav, mountAmbient, renderShell, setNavCollapsed, setNavOpen } from "./ui.js";
import { mountTransportWidget } from "./transport-widget.js";
import { canReviewCatalog } from "./catalog-review.js";

mountScrollMemory();
normalizeRoute();
if (document.body.classList.contains("feature-page")) {
  document.body.classList.remove("feature-page");
  for (const style of document.querySelectorAll("[data-feature-style]")) style.remove();
  for (const style of document.querySelectorAll("[data-app-style]")) style.disabled = false;
}
applyDarkTheme();
mountAmbient();
mountTransportWidget();
applyNavPreference();

const app = document.querySelector("#app");
let mode = "loading";
let shellUser = null;
let pendingAuthError = "";
let appTicket = 0; // showApp 이 탈퇴 대기 확인을 기다리는 동안 다른 화면으로 바뀌었으면 늦은 결과를 버린다

function renderLoading() {
  app.innerHTML = `<p class="boot">로그인 상태를 확인하고 있습니다.</p>`;
  mode = "loading";
}

async function showPage() {
  const main = document.querySelector("#main");
  const nav = document.querySelector("#nav");
  if (!main || !nav) return;
  // renderRoute 가 #main 을 새 요소로 바꾸므로(이전 화면의 처리기 정리) 화면 이름은 그 안에서 적는다.
  const activeId = await renderRoute(main);
  if (!activeId) return;
  const label = routes.find((route) => route.id === activeId)?.label ?? ({ transport: "배 시간표·헬리오스탑", "catalog-review": "비공개 검토", "monster-trash": "삭제한 몬스터", "quest-trash": "삭제한 퀘스트", "quest-review": "퀘스트 검토함", "quest-levels": "시작 레벨 확인" })[activeId];
  // 화면이 정한 제목(예: 고른 몬스터)이 있으면 그것을 쓴다.
  document.title = document.querySelector("#main")?.dataset.docTitle || (activeId === "dashboard" ? "Your Maple 유얼메이플 | 메랜·메이플랜드 계산기·도감·시간표"
    : `${activeId === "dojo" ? "무릉도장 계산기" : label ?? "Your Maple"} | Your Maple`);
  renderNav(nav, activeId);
  renderCrumb(document.querySelector("[data-crumb]"), activeId);
  setNavOpen(false);
  closeLinkPanel();
}

function syncSoundToggle() {
  const button = document.querySelector("[data-sound-toggle]");
  if (!button) return;
  const on = isSoundOn();
  button.setAttribute("aria-pressed", String(on));
  const label = on ? "효과음 켜짐" : "효과음 꺼짐";
  button.querySelector("span").textContent = label;
  button.title = `${label} · 누르면 ${on ? "끄기" : "켜기"}`;
}

// 로그인 없이도 앱을 연다(2026-10-19). session 이 없으면 계산기·홈 소개만 쓰고, 저장하거나 내 기록 화면을 열 때 로그인 화면을 띄운다.
async function showApp(session) {
  const userId = session?.user?.id ?? "";
  // 처음 열 때, 로그인 화면에서 돌아올 때, 로그인·로그아웃으로 사용자가 바뀔 때는 틀부터 다시 그린다.
  const entered = mode !== "app" || shellUser !== userId;
  setSession(session);
  const ticket = ++appTicket;
  // 탈퇴 대기 중인 계정은 앱 대신 탈퇴 대기 화면만 본다(2026-10-28 사용자 요청).
  if (entered && userId) {
    const pending = await loadPendingDeletion();
    if (ticket !== appTicket) return;
    if (pending) {
      showDeletion(pending, userId);
      return;
    }
  }
  // 완성 전 메뉴(맵·퀘스트)는 관리자에게만 보이므로 틀을 그리기 전에 관리자인지 확인한다.
  if (entered) {
    const admin = userId ? await canReviewCatalog().catch(() => false) : false;
    if (ticket !== appTicket) return;
    setAdminMode(admin);
  }
  if (entered) {
    clearToasts();
    renderShell();
    mountTransportWidget();
    syncSoundToggle();
    mountFeatureSearch();
    if (userId) mountProfile();
    mode = "app";
    shellUser = userId;
  }
  for (const node of document.querySelectorAll("[data-logged-in]")) node.hidden = !userId;
  for (const node of document.querySelectorAll("[data-logged-out]")) node.hidden = Boolean(userId);
  if (!entered) return;
  // 로그인하고 돌아왔으면 저장하려던 화면으로 간다(그 화면이 맡겨 둔 입력값을 되살린다).
  const next = userId ? takeNext() : null;
  if (next?.route && next.route !== getRouteId()) navigate(next.route);
  else showPage();
}

function showDeletion(pending, userId) {
  clearToasts();
  renderDeletionScreen(app, pending);
  mountTransportWidget();
  mode = "deletion";
  shellUser = userId;
}

// 탈퇴 신청(내 계정 창)·탈퇴 취소(탈퇴 대기 화면) 뒤 화면을 바꾼다.
window.addEventListener("account-deletion-change", (event) => {
  const userId = currentSession()?.user?.id;
  if (!userId) return;
  if (event.detail?.pending) {
    appTicket += 1;
    showDeletion(event.detail.pending, userId);
    return;
  }
  mode = "loading";
  showApp(currentSession());
});

function showLogin({ failure = "", reason = "" } = {}) {
  appTicket += 1;
  renderLogin(app, { failure, reason });
  mountTransportWidget();
  mode = "login";
}

function showSetup(error) {
  const message = translateAuthError(error);
  const title = message.includes("라이브러리") ? "연결할 수 없습니다" : "설정이 필요합니다";
  appTicket += 1;
  renderSetup(app, message, title);
  mountTransportWidget();
  mode = "setup";
}

document.body.addEventListener("click", async (event) => {
  const navCategory = event.target.closest("[data-nav-cat]");
  if (navCategory) {
    sfx("tick");
    toggleNavCategory(navCategory);
    return;
  }
  const plannedEnhance = event.target.closest("[data-planned-enhance]");
  if (plannedEnhance) {
    if (plannedEnhance.classList.contains("is-shaking")) return;
    plannedEnhance.classList.add("is-shaking");
    window.setTimeout(() => plannedEnhance.classList.remove("is-shaking"), 450);
    sfx("fail");
    notify("아직 개발 중이에요", "error");
    return;
  }
  if (event.target.closest(".nav-sub, .nav-home, .nav-single, [data-brand-home]")) sfx("tick");
  // 이미 홈에서 로고를 누르면 주소가 그대로라 화면 이동이 없으니 모바일 메뉴만 닫는다.
  if (event.target.closest("[data-brand-home]") && !isDesktopNav()) setNavOpen(false);
  if (event.target.closest("[data-sound-toggle]")) {
    const on = !isSoundOn();
    setSoundOn(on);
    syncSoundToggle();
    if (on) sfx("check");
    return;
  }
  if (event.target.closest("[data-open-nav]")) {
    if (isDesktopNav()) setNavCollapsed(!document.body.classList.contains("nav-collapsed"));
    else setNavOpen(true);
  }
  if (event.target.closest("[data-close-nav]")) {
    if (isDesktopNav()) setNavCollapsed(true);
    else setNavOpen(false);
  }
  if (event.target.closest("[data-quick-nav='links']")) {
    if (!isDesktopNav()) setNavOpen(false);
    if (!isLoggedIn()) {
      navigatePath("/links/");
      return;
    }
    openLinkPanel();
    return;
  }
  const deletionCancel = event.target.closest("[data-deletion-cancel]");
  if (deletionCancel) {
    await cancelPendingDeletion(deletionCancel);
    return;
  }
  if (event.target.closest("[data-account-open]")) {
    openAccountDialog();
    return;
  }
  if (event.target.closest("[data-login-open]")) {
    sfx("tick");
    rememberNext(getRouteId(), "");
    showLogin();
    return;
  }
  // 로그인 화면에서 돌아오면 지금 화면을 다시 그린다.
  if (event.target.closest("[data-login-cancel]")) {
    sfx("tick");
    cancelLogin();
    mode = "loading";
    showApp(currentSession());
    return;
  }
  if (event.target.closest("[data-link-panel-close], [data-link-panel-manage]")) {
    closeLinkPanel();
  }
  const openLinkButton = event.target.closest("[data-open-link]");
  if (openLinkButton) {
    closeLinkPanel();
    window.open(openLinkButton.dataset.openLink, "_blank", "noopener,noreferrer");
    return;
  }
  if (event.target.closest("[data-logout]")) {
    const button = event.target.closest("[data-logout]");
    button.disabled = true;
    try {
      await signOut();
    } catch (error) {
      button.disabled = false;
      notify(translateAuthError(error), "error");
    }
  }
});

document.body.addEventListener(
  "error",
  (event) => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.matches("[data-favicon]")) return;
    image.hidden = true;
    const letter = image.parentElement?.querySelector(".link-mark-letter");
    if (letter) letter.hidden = false;
  },
  true,
);

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && isLinkPanelOpen()) closeLinkPanel();
});

document.body.addEventListener("click", followRoute);
window.addEventListener("popstate", () => {
  normalizeRoute();
  if (mode === "app") showPage();
  else if (mode === "login") {
    cancelLogin();
    showApp(currentSession());
  }
});
window.addEventListener("hashchange", () => {
  const before = location.pathname + location.search;
  normalizeRoute();
  if (mode === "app" && before !== location.pathname + location.search) showPage();
});

renderLoading();
startAuth((session, event, error) => {
  if (event === "CONFIG_ERROR") {
    showSetup(error);
    return;
  }
  // 구글·디스코드에서 로그인·계정 연결을 취소했거나 실패해서 돌아온 경우. 세션 확인보다 먼저 오므로,
  // 이유를 들고 있다가 다음 화면(앱 또는 로그인)을 그린 뒤 알린다.
  if (event === "OAUTH_ERROR") {
    pendingAuthError = error?.message || "로그인하지 못했습니다.";
    if (mode === "app") {
      notify(pendingAuthError, "error");
      pendingAuthError = "";
    }
    return;
  }
  const failure = pendingAuthError;
  pendingAuthError = "";
  // 로그인 화면에 있는 동안 로그인 전 상태가 다시 오면(토큰 갱신 실패 등) 그대로 둔다.
  if (!session && mode === "login") {
    if (failure) notify(failure, "error");
    return;
  }
  // 로그인 실패로 돌아왔으면 로그인 화면에 이유를 보여 준다.
  if (!session && failure) {
    showLogin({ failure, reason: pendingReason() });
    return;
  }
  showApp(session);
  if (failure) notify(failure, "error");
});

// 계산기 화면이 저장 버튼에서 부른다(requireLogin): 입력값은 session.js 가 맡아 두었다.
onLoginRequest((reason) => {
  sfx("tick");
  showLogin({ reason });
});
