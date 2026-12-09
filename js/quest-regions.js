// 퀘스트 정보 지역 묶음(2026-12-07 사용자 요청: 퀘스트를 지역별로 나누기).
// 수집 자료의 지역(region)은 마을 단위이고 위 묶음(region_group)은 비어 있는 것이 많아, 화면에서 쓰는 큰 지역 묶음을 여기서 정한다.
// 여기 없는 지역은 "기타"로 모은다(새 지역이 등록되면 이 표에 더한다). '' 는 지역 없음.
export const QUEST_AREAS = [
  { id: "maple", name: "메이플 아일랜드", regions: ["메이플아일랜드"] },
  { id: "victoria", name: "빅토리아 아일랜드", regions: ["헤네시스", "엘리니아", "커닝시티", "페리온", "리스항구", "슬리피우드", "노틸러스호", "플로리다비치", "커닝스퀘어", "버섯의 성"] },
  { id: "ossyria", name: "오르비스·엘나스", regions: ["오르비스", "엘나스", "폐광", "아쿠아로드"] },
  { id: "ludus", name: "루디브리엄", regions: ["루디브리엄", "아랫마을", "지구방위본부"] },
  { id: "desert", name: "무릉·니할사막", regions: ["무릉도원", "아리안트", "마가티아"] },
  { id: "leafre", name: "리프레·시간의 신전", regions: ["미나르숲", "시간의신전"] },
  { id: "ereve", name: "에레브", regions: ["에레브"] },
  { id: "rien", name: "리엔", regions: ["리엔"] },
  { id: "edelstein", name: "에델슈타인", regions: ["에델슈타인", "레벤광산"] },
  { id: "masteria", name: "마스테리아", regions: ["뉴리프시티", "크림슨우드"] },
  // 일본도 세계여행으로 간다(2026-12-07 사용자 결정).
  { id: "world", name: "세계여행", regions: ["쇼와마을", "버섯신사", "카에데성", "말레이시아", "태국", "중국", "대만", "세계여행"] },
];
export const OTHER_AREA = { id: "other", name: "기타", regions: [] };

const AREA_OF = new Map(QUEST_AREAS.flatMap(area => area.regions.map(region => [region, area.id])));

// 지역 이름 → 큰 지역 id. 표에 없거나 지역이 없으면 other.
export function questAreaOf(region) {
  return AREA_OF.get(String(region ?? "")) ?? OTHER_AREA.id;
}

// 서버가 돌려준 지역별 개수({지역: n})와 완료 개수로 큰 지역 목록을 만든다.
// 큰 지역마다 { id, name, total, done, can, canDone, regions: [{ name, total, done, can, canDone }] }, 퀘스트가 없는 큰 지역은 뺀다.
// can·canDone: 고른 캐릭터의 직업이 깰 수 있는 퀘스트 수와 그중 깬 수(sql/093 job_regions·job_done_regions). 직업 기준 개수가 없으면 total·done 과 같다.
// 지역 순서는 표에 적은 순서, 기타 안에서는 많은 순이고 지역 없음('')은 맨 끝.
export function questAreas(counts = {}, doneCounts = {}, jobCounts = null, jobDoneCounts = null) {
  const out = [...QUEST_AREAS, OTHER_AREA].map(area => ({ id: area.id, name: area.name, total: 0, done: 0, can: 0, canDone: 0, regions: [] }));
  const byId = new Map(out.map(area => [area.id, area]));
  for (const [name, n] of Object.entries(counts ?? {})) {
    const total = Number(n) || 0;
    if (!total) continue;
    const done = Math.min(total, Number(doneCounts?.[name]) || 0);
    const can = jobCounts ? Math.min(total, Number(jobCounts[name]) || 0) : total;
    const canDone = jobCounts ? Math.min(can, Number(jobDoneCounts?.[name]) || 0) : done;
    const area = byId.get(questAreaOf(name));
    area.regions.push({ name, total, done, can, canDone });
    area.total += total;
    area.done += done;
    area.can += can;
    area.canDone += canDone;
  }
  for (const area of out) {
    const order = new Map((QUEST_AREAS.find(a => a.id === area.id)?.regions ?? []).map((name, index) => [name, index]));
    area.regions.sort((a, b) => (a.name === "") - (b.name === "") || (order.get(a.name) ?? 999) - (order.get(b.name) ?? 999) || b.total - a.total || a.name.localeCompare(b.name, "ko"));
  }
  return out.filter(area => area.total > 0);
}

// 큰 지역에서 실제로 서버에 보낼 지역 이름 목록. 지역 하나를 고르면 그것만, 큰 지역 전체면 표에 적은 지역 전부.
// 기타는 표에 없는 지역이라 서버가 알려 준 개수(areas)를 알아야 만들 수 있다 — 아직 모르면 null.
export function questRegionFilter(areas, areaId, region) {
  if (!areaId) return [];
  if (region != null && region !== "*") return [region];
  const known = QUEST_AREAS.find(area => area.id === areaId);
  if (known) return [...known.regions];
  if (areaId !== OTHER_AREA.id || !areas) return null;
  return areas.find(area => area.id === areaId)?.regions.map(r => r.name) ?? [];
}
