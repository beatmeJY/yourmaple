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
// 들어온 포탈과 같은 무리의 포탈로만 나갈 수 있다. 길찾기에서만 쓴다.
// 잊힌 길: 위층 portal1·5·6, 아래층 portal2·3·4 (포탈 y 좌표로 확인 [실측])
export const MAP_ZONES = {
  "610010005": [["portal1", "portal5", "portal6"], ["portal2", "portal3", "portal4"]],
};
// 그 포탈 이름이 몇 번째 무리인지. 나뉜 맵이 아니거나 모르는 이름이면 -1
export function portalZone(mapId, portalName) {
  const zones = MAP_ZONES[String(mapId)];
  if (!zones || !portalName) return -1;
  return zones.findIndex(names => names.includes(String(portalName)));
}
