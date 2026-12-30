// 메뉴를 추가할 때는 분류의 routes에 한 줄 넣고, js/pages/ 에 화면 파일을 추가합니다.
// 분류는 4개로 묶는다: 내 기록 · 컨텐츠 · 도감&편의 · 제작·강화(2026-12-30 사용자 결정). 기능마다 다른 icon 을 붙인다(접은 분류는 아이콘만 보인다).
// label은 메뉴 이름(짧게), title은 탭 제목(없으면 label)입니다.
// auth: true = 내 기록을 보여 주는 화면이라 로그인해야 열린다. 없으면 로그인 없이도 열리는 계산기(저장할 때만 로그인).
// hue는 분류 색(oklch(0.8 0.13 hue))입니다.
// quick: true는 페이지 이동 대신 버튼으로 동작합니다(예: 링크 패널).
// dev: true는 개발 중이라 운영 주소에서는 숨깁니다(주소에 ?dev 를 붙이면 보임, js/dev-mode.js).
// admin: true는 아직 완성되지 않아 관리자(도감 검토 운영자) 계정에만 보입니다(2026-11-23 사용자 요청. 맵은 2026-11-29, 퀘스트는 2026-12-07 공개).
//   운영 주소에서 관리자가 아니면 메뉴·검색·홈에서 빠지고 주소로 열어도 홈으로 갑니다. 로컬·?dev 에서는 늘 보입니다.
//   관리자 여부는 로그인 뒤 main.js 가 확인해 setAdminMode 로 알려 줍니다.
// event: true는 기간이 있는 컨텐츠(js/events.js 의 같은 id)로, 기간이 지나면 메뉴에 "종료"로 흐리게 보입니다.
import { eventEnded, eventOf } from "./events.js";
import { devMode } from "./dev-mode.js";
import { accountMenuFaceUrl } from "./profile.js";
import { escapeHtml } from "./format.js";

export const homeRoute = { id: "dashboard", label: "홈", glyph: "⌂" };

// 게임 그림은 저장소에 내려받지 않고 공개 주소로 불러온다.
const gameItem = (id, version = 100) => `https://maplestory.io/api/gms/${version}/item/${id}/icon?resize=2`;

const allCategories = [
  { id: "mine", label: "내 기록", hue: 295, routes: [
    { id: "characters", label: "캐릭터 관리", icon: "img/account-default-1.png", aliases: ["계정·캐릭", "얼굴", "대표 캐릭터", "계정"] },
    { id: "homework", label: "숙제 체크리스트", icon: gameItem(4001308, 83), aliases: ["보스", "파풀라투스", "피아누스", "자쿰", "혼테일", "핑크빈", "파퀘", "파티 퀘스트", "일일", "체크"] },
    { id: "hunts", label: "사냥 기록", icon: gameItem(4000114, 83), aliases: ["경험치·사냥터", "타이머", "시간당", "사냥 측정"] },
    { id: "level-plan", label: "레벨업 계산", icon: "img/exp-coupon-3x.png", aliases: ["경험치·사냥터", "경험치 쿠폰", "경쿠", "레벨업 시간"] },
    { id: "trades", label: "거래 내역", icon: "img/trade-icon.png", aliases: ["매수", "매도", "장부", "손익"] },
    { id: "notes", label: "메모", icon: gameItem(4031508, 83) },
    // 링크는 화면이 아니라 떠 있는 패널(quick).
    { id: "links", label: "링크", icon: gameItem(5040000, 83), aliases: ["바로가기", "즐겨찾기"], quick: true },
  ] },
  { id: "content", label: "컨텐츠", hue: 25, routes: [
    { id: "dojo", label: "무릉도장", icon: "img/dojo-icon.png", aliases: ["층별 기록", "허리띠 시세", "검은띠", "허리띠", "수련 점수", "무릉"] },
    { id: "monster-park", label: "몬스터파크", title: "몬스터파크 계산기", icon: "img/monster-park.png", aliases: ["몬스터파크 계산기", "몬파", "이벤트"], event: true },
  ] },
  { id: "guide", label: "도감&편의", hue: 150, routes: [
    { id: "monsters", label: "몬스터", title: "몬스터 도감", icon: "img/monster-icon.png", aliases: ["몬스터 도감", "몬스터 정보", "몹", "드랍", "명중", "약점", "레범몬", "보스"] },
    { id: "item-catalog", label: "아이템", title: "아이템 도감", icon: gameItem(2070006), aliases: ["아이템 도감", "아이템 정보", "장비", "드랍", "옵션"] },
    { id: "maps", label: "맵·길찾기", title: "맵 정보·길찾기", icon: "img/map-victoria.png", aliases: ["맵 정보", "길찾기", "가는 길", "포탈", "사냥터"] },
    { id: "npcs", label: "NPC", title: "NPC 정보", icon: "https://maplestory.io/api/gms/83/npc/9010000/icon", aliases: ["NPC 정보", "엔피씨", "상점"] },
    { id: "quests", label: "퀘스트", title: "퀘스트 정보", icon: "img/quest-icon.png", aliases: ["퀘스트 정보", "연퀘", "선행 퀘스트", "보상"] },
    { id: "money-quests", label: "돈 되는 퀘스트", icon: "img/meso-bundle.png", auth: true },
    { id: "potions", label: "물약 효율", icon: gameItem(2000000), aliases: ["펫", "엘릭서", "포션", "묘묘", "회복"] },
    { id: "meso-point", label: "메포 비율", title: "메포 비율 계산", icon: gameItem(5680148, 200), aliases: ["메포 비율 계산", "현금", "메소", "메이플포인트", "월코"] },
    { id: "transport", label: "배 시간표", title: "배 시간표·헬리오스탑", icon: "img/ship-icon.png", aliases: ["배 시간표·헬리오스탑", "교통", "엘리베이터", "탑승", "출발", "오르비스", "루디브리엄"] },
    { id: "money-quest-admin", label: "추천 퀘스트 관리", icon: "img/quest-icon.png", admin: true, auth: true },
    { id: "my-quests", label: "내 퀘스트 기록", icon: "img/quest-icon.png", dev: true }, // 예전 개인 기록 화면(2026-12-07 숨김)
  ] },
  { id: "craft", label: "제작·강화", hue: 210, routes: [
    { id: "maker", label: "보석 제작", icon: "img/maker-icon.png", aliases: ["메이커", "크리스탈", "보석", "마스터리"] },
    { id: "maker-craft", label: "리버스 제작", icon: gameItem(1302086, 83), aliases: ["메이커", "타임리스", "시간의 조각", "크리스탈"] },
    { id: "maker-enchant", label: "장비 옵션 부여", icon: "img/maker/str_crystal-high.png", aliases: ["메이커", "크리스탈", "보석", "촉진제"] },
    { id: "chaos-scroll", label: "혼돈의 주문서", icon: "img/chaos-scroll.png", aliases: ["강화", "혼줌", "혼주문", "주문서", "작"] },
    { id: "enhance", label: "강화 계산", icon: "img/enhance-icon.png", dev: true },
  ] },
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

export let routes = [homeRoute, ...categories.flatMap((category) => category.routes)];

/** 관리자 계정인지 알려 준다. 바뀌었으면 true(메뉴를 다시 그려야 함). */
export function setAdminMode(on) {
  if (adminMode === Boolean(on)) return false;
  adminMode = Boolean(on);
  categories = visibleCategories();
  routes = [homeRoute, ...categories.flatMap((category) => category.routes)];
  return true;
}

export function categoryOf(routeId) {
  return categories.find((category) => category.routes.some((route) => route.id === routeId)) ?? null;
}

/** 기간이 지난 컨텐츠인지. 다시 열리면 js/events.js 의 기간만 바꾸면 "종료" 표시가 빠진다. */
export const isEndedRoute = (route) => Boolean(route?.event && eventEnded(eventOf(route.id)));

/** 메뉴·홈·검색에 쓰는 아이콘 안쪽: 그림(icon)이 있으면 그림, 없으면 글자(glyph). 캐릭터 관리는 대표 캐릭터 얼굴 */
export function glyphInner(item) {
  if (item?.id === "characters") return `<img class="glyph-icon account-menu-face" data-account-face src="${escapeHtml(accountMenuFaceUrl())}" alt="" width="36" height="36" />`;
  return item?.icon ? `<img class="glyph-icon" src="${item.icon}" alt="" width="36" height="36" />` : String(item?.glyph ?? "");
}
