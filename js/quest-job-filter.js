// 캐릭터 직업으로 깰 수 있는 퀘스트 가리기(2026-12-07 사용자 요청·결정, sql/093 catalog_quest_job_ids·catalog_quest_for_job 과 같은 규칙).
// - 퀘스트 직업 칸(게임 직업 번호)이 비어 있으면 모든 직업. 있으면 캐릭터가 지나왔거나 앞으로 갈 직업 번호와 하나라도 겹칠 때.
// - 캐릭터 직업 번호: 그 계열의 초보 직업(모험가 0·시그너스 1000·아란 2000·레지스탕스 3000) + 1차 + 자기 갈래의 2~4차.
//   1차 직업(검사 등)은 아직 갈래를 안 정해 그 계열 갈래 전부.
// - 지역 규칙: 에레브는 시그너스 기사단만, 리엔은 아란만(사용자 [진술]). 직업 칸이 빈 퀘스트에만 쓴다(칸이 있으면 칸이 우선).
// - 직업을 모르는 캐릭터(직업 미정·목록에 없는 직업)는 null → 가리지 않는다.
const BRANCHES = {
  swordsman: [100, 0, [110, 120, 130]], fighter: [100, 0, [110]], crusader: [100, 0, [110]], hero: [100, 0, [110]],
  page: [100, 0, [120]], knight: [100, 0, [120]], paladin: [100, 0, [120]],
  spearman: [100, 0, [130]], "dragon-knight": [100, 0, [130]], "dark-knight": [100, 0, [130]],
  magician: [200, 0, [210, 220, 230]], "wizard-fp": [200, 0, [210]], "mage-fp": [200, 0, [210]], "archmage-fp": [200, 0, [210]],
  "wizard-il": [200, 0, [220]], "mage-il": [200, 0, [220]], "archmage-il": [200, 0, [220]],
  cleric: [200, 0, [230]], priest: [200, 0, [230]], bishop: [200, 0, [230]],
  archer: [300, 0, [310, 320]], hunter: [300, 0, [310]], ranger: [300, 0, [310]], bowmaster: [300, 0, [310]],
  crossbowman: [300, 0, [320]], sniper: [300, 0, [320]], marksman: [300, 0, [320]],
  rogue: [400, 0, [410, 420]], assassin: [400, 0, [410]], hermit: [400, 0, [410]], "night-lord": [400, 0, [410]],
  bandit: [400, 0, [420]], "chief-bandit": [400, 0, [420]], shadower: [400, 0, [420]],
  pirate: [500, 0, [510, 520]], infighter: [500, 0, [510]], buccaneer: [500, 0, [510]], viper: [500, 0, [510]],
  gunslinger: [500, 0, [520]], valkyrie: [500, 0, [520]], captain: [500, 0, [520]],
  "soul-master": [1100, 1000, [1110]], "flame-wizard": [1200, 1000, [1210]], "wind-breaker": [1300, 1000, [1310]],
  "night-walker": [1400, 1000, [1410]], striker: [1500, 1000, [1510]],
  "battle-mage": [3200, 3000, [3210]], aran: [2100, 2000, [2110]],
};

/** 캐릭터 직업 id(jobs.id) → 깰 수 있는 퀘스트 직업 번호(오름차순). 모르면 null. */
export function questJobIds(jobId) {
  const row = BRANCHES[String(jobId ?? "")];
  if (!row) return null;
  const [first, beginner, branches] = row;
  return [...new Set([beginner, first, ...branches.flatMap(b => [b, b + 1, b + 2])])].sort((a, b) => a - b);
}

/** 퀘스트({ jobs, region })를 이 직업 번호(questJobIds 결과)로 깰 수 있는지. ids 가 null 이면 늘 true. */
export function questForJob(quest, ids) {
  if (!ids) return true;
  const jobs = Array.isArray(quest?.jobs) ? quest.jobs.map(Number) : [];
  if (jobs.length) return jobs.some(j => ids.includes(j));
  if (quest?.region === "에레브") return ids.some(j => j >= 1000 && j < 2000);
  if (quest?.region === "리엔") return ids.some(j => j >= 2000 && j < 2200);
  return true;
}

export const QUEST_JOB_IDS = Object.keys(BRANCHES);

// "메랜 퀘스트만"(2026-12-10 사용자 요청, sql/114 catalog_quest_in_mapleland 와 같은 규칙).
// 메이플랜드에 있는 직업: 모험가(0, 100~422, 500~522 중 캐논슈터 501 제외), 시그너스(1000~1599), 배틀메이지(3000, 3200번대).
// 아란·에반·듀얼블레이드(430번대) 등은 아직 없다. 직업 칸이 있으면 하나라도 있는 직업이면 메랜 퀘스트, 칸이 비었으면 리엔(아란 지역)만 아님.
const inMaplelandJob = j => j === 0 || (j >= 100 && j <= 422) || (j >= 500 && j <= 522 && j !== 501) || (j >= 1000 && j <= 1599) || j === 3000 || (j >= 3200 && j <= 3299);
export function questInMapleland(quest) {
  const jobs = Array.isArray(quest?.jobs) ? quest.jobs.map(Number) : [];
  return jobs.length ? jobs.some(inMaplelandJob) : (quest?.region ?? "") !== "리엔";
}
