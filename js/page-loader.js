// 화면 파일 불러오기(2026-12-30). 배포할 때 tools/stamp_version.py 가 화면 파일 끝에 `export const BUILD` 를 붙인다.
// 탭을 열어 둔 사이 새로 배포되면 옛 앱이 새 화면 파일을 받는다. 그대로 그리면 session.js 같은 공용 파일이 두 벌이 되어
// 로그인했는데도 로그인하라고 나오므로, 버전이 다르면 그리지 않고 새로고침해 앱 전체를 새 버전으로 맞춘다.

const RELOAD_KEY = "ym-build-reload";

/** 이 파일 주소에 붙은 배포 버전. 로컬처럼 붙지 않았으면 빈 글자. */
export const buildOf = (url) => new URL(url).searchParams.get("v") ?? "";

/** 둘 다 버전이 있고 서로 다를 때만 섞인 것으로 본다(로컬은 버전이 없어 늘 false). */
export const isMixedBuild = (appBuild, page) => Boolean(appBuild && page?.BUILD && appBuild !== page.BUILD);

/**
 * 같은 두 버전 사이에서는 한 번만 새로고침한다(서버가 옛 HTML 을 잠깐 더 줘도 끝없이 반복하지 않게).
 * 기억할 수 없는 브라우저도 반복을 막을 길이 없으므로 새로고침하지 않는다.
 */
export function claimReload(storage, appBuild, pageBuild) {
  const mark = `${appBuild}>${pageBuild}`;
  try {
    if (storage.getItem(RELOAD_KEY) === mark) return false;
    storage.setItem(RELOAD_KEY, mark);
    return true;
  } catch {
    return false;
  }
}

const COPY = {
  failed: ["화면을 불러오지 못했어요", "인터넷 연결을 확인하고 다시 시도해 주세요. 저장해 둔 기록은 그대로예요."],
  updated: ["새 버전이 나왔어요", "새로고침하면 바로 이어서 쓸 수 있어요. 저장해 둔 기록은 그대로예요."],
};

/** 화면 대신 보여 줄 안내. kind: failed(못 불러옴) · updated(버전이 섞임) */
export function renderPageNotice(root, kind) {
  const [title, text] = COPY[kind];
  root.innerHTML = `<section class="page-notice ym-glass" role="alert">
    <span class="page-notice-mark" aria-hidden="true">${kind === "updated" ? "✨" : "🍁"}</span>
    <h1>${title}</h1>
    <p>${text}</p>
    <button type="button" class="page-notice-button" data-page-retry>${kind === "updated" ? "새로고침" : "다시 시도"}</button>
  </section>`;
  const hint = root.querySelector("p");
  // 못 받은 파일은 브라우저가 실패를 기억할 수 있어 페이지를 새로 연다. 끊긴 채로 새로 열면 브라우저 오류 화면이 되므로 그때는 안내만 한다.
  root.querySelector("[data-page-retry]").addEventListener("click", () => {
    if (navigator.onLine === false) hint.textContent = "아직 인터넷에 연결되지 않았어요. 연결된 뒤 다시 눌러 주세요.";
    else location.reload();
  });
}
