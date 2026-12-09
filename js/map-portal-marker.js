// 좌표는 검증된 포탈 위치만 받는다. 색뿐 아니라 글자와 모양으로도 역할을 구분한다.
// role: 길찾기 첫 맵의 다음 포탈은 'start'(출발), 마지막 맵의 들어온 곳은 'goal'(도착)로 더 크게 보인다(2026-12-09 사용자 요청).
export function portalMarkerHtml(position, kind = 'next', role = '') {
  if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y) || position.x < 0 || position.x > 100 || position.y < 0 || position.y > 100) return '';
  const entry = kind === 'entry', both = kind === 'both';
  const start = role === 'start' && !entry, goal = role === 'goal' && entry;
  const label = goal ? '도착!' : start ? '출발 · 여기로 이동' : both ? '도착 · 다음 이동' : entry ? '들어온 곳' : '다음 이동';
  const icon = goal ? '★' : start ? '▶' : entry ? '●' : both ? '↗' : '➜';
  const edge = position.x < 15 ? ' is-left' : position.x > 85 ? ' is-right' : '';
  return `<span class="map-location-pin is-${entry ? 'entry' : both ? 'both' : 'next'}${start ? ' is-start' : ''}${goal ? ' is-goal' : ''}${edge}${position.y < 16 ? ' is-below' : ''}" ${entry ? 'data-route-entry' : both ? 'data-route-entry data-route-portal' : 'data-route-portal'} style="left:${position.x}%;top:${position.y}%" role="img" aria-label="${label}"><span class="map-location-beam" aria-hidden="true"></span><span class="map-location-wave" aria-hidden="true"></span><span class="map-location-ring" aria-hidden="true"></span><b><em aria-hidden="true">${icon}</em>${label}</b></span>`;
}
