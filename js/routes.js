// 메뉴를 추가할 때는 분류의 routes에 한 줄 넣고, js/pages/ 에 화면 파일을 추가합니다.
// auth: true = 내 기록을 보여 주는 화면이라 로그인해야 열린다. 없으면 로그인 없이도 열리는 계산기(저장할 때만 로그인).
// hue는 분류 색(oklch(0.8 0.13 hue))이고, glyph는 사이드바 아이콘 글자입니다. icon(그림 경로)이 있으면 글자 대신 그림을 씁니다(무릉도장, 2026-10-21).
// quick: true는 페이지 이동 대신 버튼으로 동작합니다(예: 링크 패널).
// dev: true는 개발 중이라 운영 주소에서는 숨깁니다(주소에 ?dev 를 붙이면 보임, js/dev-mode.js).
// admin: true는 아직 완성되지 않아 관리자(도감 검토 운영자) 계정에만 보입니다(2026-11-23 사용자 요청. 맵은 2026-11-29, 퀘스트는 2026-12-07 공개).
//   운영 주소에서 관리자가 아니면 메뉴·검색·홈에서 빠지고 주소로 열어도 홈으로 갑니다. 로컬·?dev 에서는 늘 보입니다.
//   관리자 여부는 로그인 뒤 main.js 가 확인해 setAdminMode 로 알려 줍니다.
// 이벤트는 보관함에 모으고, 기간이 지나도 개별 주소와 검색은 유지한다.
import { eventPages } from "./events.js";
import { devMode } from "./dev-mode.js";
import { accountMenuFaceUrl } from "./profile.js";
import { escapeHtml } from "./format.js";

export const homeRoute = { id: "dashboard", label: "홈", glyph: "⌂" };

const allCategories = [
  { id: "account", label: "계정·캐릭", glyph: "캐", icon: "img/account-default-1.png", hue: 295, routes: [{ id: "characters", label: "캐릭터 관리", aliases: ["얼굴", "대표 캐릭터", "계정"] }, { id: "homework", label: "숙제 체크리스트", aliases: ["보스", "파풀라투스", "피아누스", "자쿰", "혼테일", "핑크빈", "파퀘", "파티 퀘스트", "일일", "체크"] }] },
  { id: "hunt", label: "경험치·사냥터", glyph: "EXP", icon: "img/exp-coupon-3x.png", hue: 150, routes: [{ id: "hunts", label: "사냥 기록", aliases: ["타이머", "시간당", "사냥 측정"] }, { id: "level-plan", label: "레벨업 계산", aliases: ["경험치 쿠폰", "경쿠", "레벨업 시간"] }] },
  { id: "event", label: "이벤트", glyph: "✦", hue: 295, routes: [{ id: "events", label: "이벤트 보관함" }] },
  { id: "dojo", label: "무릉도장", glyph: "武", icon: "img/dojo-icon.png", hue: 25, routes: [{ id: "dojo", label: "층별 기록 · 허리띠 시세", aliases: ["검은띠", "허리띠", "수련 점수", "무릉"] }] },
  { id: "maker", label: "메이커", glyph: "◆", icon: "img/maker-icon.png", hue: 210, routes: [{ id: "maker", label: "보석 제작", aliases: ["크리스탈", "보석", "마스터리"] }, { id: "maker-craft", label: "리버스 제작", aliases: ["타임리스", "시간의 조각", "크리스탈"] }, { id: "maker-enchant", label: "장비 옵션 부여", aliases: ["크리스탈", "보석", "촉진제"] }] },
  { id: "enhance", label: "강화", glyph: "⚒", icon: "img/enhance-icon.png", hue: 285, routes: [{ id: "chaos-scroll", label: "혼돈의 주문서", aliases: ["혼줌", "혼주문", "주문서", "작"] }, { id: "enhance", label: "강화 계산", dev: true }] },
  { id: "quest", label: "퀘스트 정보", glyph: "Q", icon: "img/quest-icon.png", hue: 85, routes: [{ id: "quests", label: "퀘스트 정보", aliases: ["연퀘", "선행 퀘스트", "보상"] }, { id: "money-quests", label: "돈 되는 퀘스트", auth: true }, { id: "money-quest-admin", label: "추천 퀘스트 관리", admin: true, auth: true }, { id: "my-quests", label: "내 퀘스트 기록", dev: true }] }, // 2026-12-07 사용자 요청으로 공용 퀘스트 정보(sql/077) 공개, 예전 개인 기록 화면은 숨김
  { id: "monster", label: "몬스터 정보", glyph: "M", icon: "img/monster-icon.png", hue: 65, routes: [{ id: "monsters", label: "몬스터 도감", aliases: ["몹", "드랍", "명중", "약점", "레범몬", "보스"] }] },
  { id: "map", label: "맵 정보", glyph: "맵", icon: "img/map-victoria.png", hue: 150, routes: [{ id: "maps", label: "맵 정보", aliases: ["길찾기", "가는 길", "포탈", "사냥터"] }, { id: "npcs", label: "NPC 정보", aliases: ["엔피씨", "상점"] }] }, // 2026-11-29 사용자 요청으로 공개, 2026-12-07 아이콘을 빅토리아 아일랜드 지도로, 2026-12-09 NPC 정보 추가(sql/102)
  { id: "item", label: "아이템 정보", glyph: "템", icon: "https://maplestory.io/api/gms/100/item/2070006/icon?resize=2", hue: 75, routes: [{ id: "item-catalog", label: "아이템 정보", aliases: ["장비", "드랍", "옵션", "아이템 도감"] }] },
  // 물약 효율 순위(2026-11-28 사용자 요청).
  { id: "potion", label: "물약 효율", glyph: "물", icon: "https://maplestory.io/api/gms/100/item/2000000/icon?resize=2", hue: 15, routes: [{ id: "potions", label: "물약 효율", aliases: ["펫", "엘릭서", "포션", "묘묘", "회복"] }] },
  // 현금·메소·포인트 가치 비교(2026-11-28 사용자 요청).
  { id: "money", label: "메포 비율 계산", glyph: "₩", icon: "https://maplestory.io/api/gms/200/item/5680148/icon?resize=2", hue: 55, routes: [{ id: "meso-point", label: "메포 비율 계산", aliases: ["현금", "메소", "메이플포인트", "월코"] }] },
  // 거래 내역은 아이템 정보 아래(2026-11-23 사용자 요청).
  { id: "trade", label: "거래 내역", glyph: "⇄", icon: "img/trade-icon.png", hue: 180, routes: [{ id: "trades", label: "거래 내역", aliases: ["매수", "매도", "장부", "손익"] }] },
  { id: "memo", label: "메모", glyph: "✎", hue: 340, routes: [{ id: "notes", label: "메모" }] },
  // 링크는 화면이 아니라 떠 있는 패널(quick). 2026-10-21 메모와 분리해 한 줄 메뉴로.
  { id: "link", label: "링크", glyph: "↗", hue: 260, routes: [{ id: "links", label: "링크", aliases: ["바로가기", "즐겨찾기"], quick: true }] },
];

let adminMode = false;
const hiddenRoute = (route) => !devMode && (route.dev || (route.admin && !adminMode));

const visibleCategories = () => allCategories
  .map((category) => ({ ...category, routes: category.routes.filter((route) => !hiddenRoute(route)) }))
  .filter((category) => category.routes.length);
// 관리자 여부가 바뀌면 다시 계산한다(가져다 쓰는 쪽은 같은 이름으로 새 값을 본다).
export let categories = visibleCategories();

/** 숨긴 화면인지(운영 주소에서 dev 없이 연 경우, 개발 중·관리자 전용 화면) */
export function isHiddenRoute(id) {
  return allCategories.some((category) => category.routes.some((route) => route.id === id && hiddenRoute(route)));
}

export let routes = [homeRoute, ...categories.flatMap((category) => category.routes), ...eventPages];

/** 관리자 계정인지 알려 준다. 바뀌었으면 true(메뉴를 다시 그려야 함). */
export function setAdminMode(on) {
  if (adminMode === Boolean(on)) return false;
  adminMode = Boolean(on);
  categories = visibleCategories();
  routes = [homeRoute, ...categories.flatMap((category) => category.routes), ...eventPages];
  return true;
}

export function categoryOf(routeId) {
  return categories.find((category) => category.routes.some((route) => route.id === routeId) || (category.id === "event" && eventPages.some(event => event.id === routeId))) ?? null;
}

/** 메뉴·홈·검색에 쓰는 분류 아이콘 안쪽: 그림(icon)이 있으면 그림, 없으면 글자(glyph) */
export function glyphInner(item) {
  if (item?.id === "account") return `<img class="glyph-icon account-menu-face" data-account-face src="${escapeHtml(accountMenuFaceUrl())}" alt="" width="36" height="36" />`;
  return item?.icon ? `<img class="glyph-icon" src="${item.icon}" alt="" width="36" height="36" />` : String(item?.glyph ?? "");
}
