import { escapeHtml } from "./format.js";
// 원본 CDN/HTTP 캐시를 재사용합니다. 시각/무작위 쿼리를 붙이지 않습니다.
export function catalogImage(url, className = "", size = 64) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return "";
    return `<img data-catalog-image class="${className}" src="${escapeHtml(parsed.href)}" alt="" width="${size}" height="${size}" loading="lazy" decoding="async" referrerpolicy="no-referrer" />`;
  } catch { return ""; }
}

// 불러왔지만 가로·세로가 8px 이하인 그림은 빈 그림으로 본다(2026-11-16: 혼테일 stand 가 4×4 빈 GIF 라 "뜬 것"으로 멈췄다).
// 한 변이 2px 이하인 띠도 빈 그림이다(2026-12-26: NPC 진진 2091008 의 stand·icon 이 1×88 빈 그림).
export function isBlankImage(image) {
  const w = image.naturalWidth, h = image.naturalHeight;
  return (w <= 8 && h <= 8) || w <= 2 || h <= 2;
}

const mounted = new WeakSet();
export function mountCatalogImageFallback(root) {
  if (mounted.has(root)) return;
  mounted.add(root);
  // 빈 그림도 못 불러온 것과 같이 다음 그림으로 넘긴다.
  root.addEventListener("load", event => {
    const image = event.target;
    if (image.matches?.("img[data-catalog-image]") && isBlankImage(image)) image.dispatchEvent(new Event("error", { bubbles: false }));
  }, true);
  root.addEventListener("error", event => {
    const image = event.target;
    if (!image.matches?.("img[data-catalog-image]")) return;
    // 원본 그림 API의 다음 동작(move → fly → stand → die1)을 차례로 불러 본다.
    const alts = (image.dataset.alts || "").split(" ").filter(Boolean);
    if (alts.length) {
      image.dataset.alts = alts.slice(1).join(" ");
      image.src = alts[0];
      return;
    }
    // 공개 그림 서버가 한꺼번에 많이 부르면 잠깐 503을 준다. data-retry 가 있으면 1.5초 뒤 그 주소로 한 번만 다시 부른다(NPC 그림, 2026-12-09).
    if (image.dataset.retry) {
      const again = image.dataset.retry;
      delete image.dataset.retry;
      setTimeout(() => { if (image.isConnected) image.src = again; }, 1500);
      return;
    }
    // 그래도 안 뜨면 관리자가 이어 둔 다른 몬스터 그림으로 한 번만 바꾼다(sql/070).
    const fallbackUrl = image.dataset.fallback;
    if (fallbackUrl) {
      delete image.dataset.fallback;
      image.classList.add("is-fallback");
      image.src = fallbackUrl;
      return;
    }
    const fallback = document.createElement("span");
    fallback.className = "catalog-image-fallback";
    fallback.textContent = "?";
    fallback.title = "이미지를 불러오지 못했습니다.";
    image.replaceWith(fallback);
  }, true);
}

// 숙제 화면에서도 사용하는 보스 계열 그림입니다. 원본 수치/이미지 URL을 DB에 덮어쓰지 않습니다.
// 출처의 특수 ID와 이름을 함께 확인해 다른 몬스터에 잘못 붙지 않도록 합니다.
// 원본 그림 주소가 있어도 이 그림을 먼저 씁니다(2026-11-16 사용자 요청: 혼테일 원본은 빈 그림뿐).
// tools/build_catalog_pages.py 의 BOSS_ART 와 같게 유지합니다.
const bossArt = {
  "8810018": { name: "혼테일", src: "img/horntail.png" },
  "8810118": { name: "카오스 혼테일", src: "img/horntail.png" },
  "8888888": { name: "자쿰", src: "img/zakum.png" },
  "8888889": { name: "카오스 자쿰", src: "img/zakum.png" },
};
// 원본 그림 API 몬스터 그림은 동작 순서대로 시도한다(2026-11-16 사용자 요청): move → fly → stand → die1.
// 저장된 주소가 원본 그림 API 주소가 아니면 그 주소 하나만 쓴다.
export const MONSTER_ACTIONS = ["move", "fly", "stand", "die1"];
export function monsterImageUrls(url) {
  let parsed;
  try { parsed = new URL(url); } catch { return []; }
  if (parsed.protocol !== "https:") return [];
  const match = /^(https:\/\/maplestory\.io\/api\/[^/]+\/[^/]+\/mob\/\d+\/render\/)[^/?#]+(.*)$/.exec(parsed.href);
  if (!match) return [parsed.href];
  return MONSTER_ACTIONS.map((action) => `${match[1]}${action}${match[2] || "?bgColor="}`);
}

export function catalogMonsterImage(row, size = 96) {
  const art = Object.hasOwn(bossArt, row.source_id) && bossArt[row.source_id].name === row.name ? bossArt[row.source_id] : null;
  if (art) return `<img data-catalog-image class="catalog-monster-image" src="${art.src}" alt="" width="${size}" height="${size}" loading="lazy" decoding="async" />`;
  // 우선순위: 원본 그림(동작 순서대로) → (모두 안 뜨거나 없으면) 관리자가 이어 둔 몬스터 그림
  const fallback = catalogImage(row.image_fallback_url, "catalog-monster-image is-fallback", size);
  const urls = monsterImageUrls(row.image_url);
  const remote = catalogImage(urls[0], "catalog-monster-image", size);
  if (remote) {
    const extra = [];
    if (urls.length > 1) extra.push(`data-alts="${escapeHtml(urls.slice(1).join(" "))}"`);
    if (fallback) extra.push(`data-fallback="${escapeHtml(new URL(row.image_fallback_url).href)}"`);
    return extra.length ? remote.replace("<img data-catalog-image", `<img data-catalog-image ${extra.join(" ")}`) : remote;
  }
  return fallback;
}

// 카오스 몬스터는 이름이 "카오스 "로 시작한다. 같은 이름의 일반 몬스터와 구분해 보이게 쓴다(2026-11-16 사용자 요청).
export function isChaosMonster(name) {
  return /^카오스\s/.test(String(name ?? ""));
}
export const chaosBadge = `<span class="mo-chaos" title="카오스 몬스터">CHAOS</span>`;
