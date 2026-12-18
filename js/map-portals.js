// 게임 원본의 "gm00" 같은 포탈은 운영자 이동용 숨은 포탈(종류 1)이라 플레이어가 쓰는 문이 아니다 [추정].
// 같은 맵으로 가는 다른 포탈이 있으면 빼서, 같은 집 입구가 두 개로 보이지 않게 한다(2026-12-09 사용자 요청).
// 그 맵으로 가는 포탈이 gm 하나뿐이면(예: 리스항구 → 무기상점) 길이 끊기지 않게 그대로 둔다.
export function playerPortals(portals) {
  if (!Array.isArray(portals)) return portals ?? [];
  const isGm = p => /^gm\d*$/i.test(String(p?.n ?? ""));
  const realTargets = new Set(portals.filter(p => !isGm(p)).map(p => String(p?.to)));
  return portals.filter(p => !isGm(p) || !realTargets.has(String(p?.to)));
}

// 한 맵 안에서 층끼리 걸어서 못 오가는 맵(2026-12-15 사용자 제보 [진술]).
// 층 번호 0은 위층, 1은 아래층. 갈림길은 위층에서 아래층으로만 이동 가능(2026-12-18 사용자 제보 [진술]).
// 잊힌 길: 위층 portal1·5·6, 아래층 portal2·3·4 (포탈 y 좌표로 확인 [실측])
export const MAP_ZONES = {
  "610010005": [["portal1", "portal5", "portal6"], ["portal2", "portal3", "portal4"]],
  "610010200": [["B1_1", "B1_2", "B1_3", "sB1_1"], ["B1_4", "B1_5", "B1_5_o", "B1_6", "B1_7"]],
  "610010201": [["B2_1", "B2_2", "B2_3", "sB2_1", "portal1", "portal2", "portal3"], ["B2_4", "B2_5", "B2_6", "B2_7", "portal4", "portal5", "portal6"]],
  "610010202": [["B3_1", "B3_2", "B3_3", "sB3_1"], ["B3_4", "B3_5", "B3_6", "B3_7"]],
};
// 그 포탈 이름이 몇 번째 무리인지. 나뉜 맵이 아니거나 모르는 이름이면 -1
export function portalZone(mapId, portalName) {
  const zones = MAP_ZONES[String(mapId)];
  if (!zones || !portalName) return -1;
  return zones.findIndex(names => names.includes(String(portalName)));
}

const DOWN_ONLY_MAPS = new Set(["610010200", "610010201", "610010202"]);
export const hasDirectionalFloors = mapId => DOWN_ONLY_MAPS.has(String(mapId));

// 도착 포탈을 모르는 갈림길은 어느 층에서도 나갈 수 있는 아래층만 허용한다.
export function arrivalZone(mapId, portalName) {
  const zone = portalZone(mapId, portalName);
  return zone < 0 && hasDirectionalFloors(mapId) ? 1 : zone;
}

export function canLeaveZone(mapId, zone, portalName) {
  if (zone < 0) return true; // 출발 맵은 어느 층에서 시작하는지 모른다.
  const exitZone = portalZone(mapId, portalName);
  return exitZone === zone || (hasDirectionalFloors(mapId) && zone === 0 && exitZone === 1);
}
