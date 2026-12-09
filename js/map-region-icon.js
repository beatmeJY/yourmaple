// 지역은 대표 마을의 작은 지도 표식을 공유합니다. 같은 주소를 써 브라우저 캐시를 재사용합니다.
const REGION_MAPS = {
  헤네시스:100000000, 엘리니아:101000000, 페리온:102000000, 커닝시티:103000000,
  리스항구:104000000, 슬리피우드:105040300, 노틸러스호:120000000,
  오르비스:200000000, 엘나스:211000000, 폐광:211000000,
  루디브리엄:220000000, 지구방위본부:221000000, 아랫마을:222000000,
  아쿠아로드:230000000, 아쿠아리움:230000000, 미나르숲:240000000, 리프레:240000000,
  무릉도원:250000000, 무릉:250000000, 백초마을:251000000,
  아리안트:260000000, 마가티아:261000000, 시간의신전:270000000,
  에레브:130000000, 리엔:140000000, 에델슈타인:310000000, 레벤광산:310000000,
  메이플아일랜드:1010000, 버섯의성:106020000, 커닝스퀘어:103000310,
  플로리다비치:110000000, 플로리나비치:110000000,
  버섯신사:800000000, 카에데성:800040000, 쇼와마을:801000000,
  네오도쿄:802000200, 대만:740000000, 중국:701000000, 태국:500000000,
  말레이시아:550000000, 뉴리프시티:600000000, 크림슨우드:610010000, 웨딩빌리지:680000000,
};
export function mapRegionIcon(street, sourceId = null) {
  const id = REGION_MAPS[String(street ?? '').replace(/\s/g,'')] ?? sourceId;
  if (!/^\d{1,9}$/.test(String(id ?? ''))) return '';
  return `<img class="map-region-icon" data-map-region-icon src="https://maplestory.io/api/gms/92/map/${Number(id)}/icon" alt="" width="20" height="20" loading="lazy" decoding="async" />`;
}
const mounted = new WeakSet();
export function mountMapRegionIcons(root) {
  if (mounted.has(root)) return;
  mounted.add(root);
  // 아이콘이 없는 지역도 이름·선택 기능은 그대로 이용할 수 있게 합니다.
  root.addEventListener('error', event => {
    if (event.target.matches?.('img[data-map-region-icon]')) event.target.hidden = true;
  }, true);
}
