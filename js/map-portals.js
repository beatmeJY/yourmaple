// 게임 원본의 "gm00" 같은 포탈은 운영자 이동용 숨은 포탈(종류 1)이라 플레이어가 쓰는 문이 아니다 [추정].
// 같은 맵으로 가는 다른 포탈이 있으면 빼서, 같은 집 입구가 두 개로 보이지 않게 한다(2026-12-09 사용자 요청).
// 그 맵으로 가는 포탈이 gm 하나뿐이면(예: 리스항구 → 무기상점) 길이 끊기지 않게 그대로 둔다.
export function playerPortals(portals) {
  if (!Array.isArray(portals)) return portals ?? [];
  const isGm = p => /^gm\d*$/i.test(String(p?.n ?? ""));
  const realTargets = new Set(portals.filter(p => !isGm(p)).map(p => String(p?.to)));
  return portals.filter(p => !isGm(p) || !realTargets.has(String(p?.to)));
}
