// 잘못된 좌표를 맵 가장자리로 밀어 붙이지 않는다. 위치 미확인과 연결 유무는 별개다.
export function mapPoint(frame, x, y) {
  if (!frame || !['x','y','w','h'].every(k => Number.isFinite(frame[k])) || frame.w <= 0 || frame.h <= 0 || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const left = (x - frame.x) / frame.w * 100, top = (y - frame.y) / frame.h * 100;
  return left >= 0 && left <= 100 && top >= 0 && top <= 100 ? {left, top} : null;
}
