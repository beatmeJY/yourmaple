// node js/quest-regions.check.mjs
import assert from "node:assert/strict";
import { QUEST_AREAS, questAreaOf, questAreas, questRegionFilter } from "./quest-regions.js";

// 같은 지역이 두 큰 지역에 들어가 있으면 안 된다.
const all = QUEST_AREAS.flatMap(a => a.regions);
assert.equal(new Set(all).size, all.length, "지역 중복");

assert.equal(questAreaOf("헤네시스"), "victoria");
assert.equal(questAreaOf("오르비스"), "ossyria");
assert.equal(questAreaOf("모르는 마을"), "other");
assert.equal(questAreaOf(""), "other");
assert.equal(questAreaOf(null), "other");

const areas = questAreas({ "엘리니아": 31, "헤네시스": 37, "오르비스": 53, "": 42, "웨딩빌리지": 2, "빈 곳": 0 }, { "헤네시스": 5, "": 1, "엘리니아": 99 });
assert.deepEqual(areas.map(a => a.id), ["victoria", "ossyria", "other"], "표 순서, 빈 큰 지역 제외");
assert.deepEqual(areas[0].regions.map(r => r.name), ["헤네시스", "엘리니아"], "표에 적은 지역 순서");
assert.equal(areas[0].total, 68);
assert.equal(areas[0].done, 5 + 31, "완료가 전체보다 많으면 전체로 자름");
assert.deepEqual(areas[2].regions.map(r => r.name), ["웨딩빌리지", ""], "지역 없음은 맨 끝, 개수 0 은 뺌");
assert.equal(areas[2].done, 1);

assert.deepEqual(questRegionFilter(areas, "", null), []);
assert.deepEqual(questRegionFilter(areas, "victoria", "*"), QUEST_AREAS[1].regions, "표에 적은 지역 전부(개수 0인 지역 포함)");
assert.deepEqual(questRegionFilter(areas, "victoria", "엘리니아"), ["엘리니아"]);
assert.deepEqual(questRegionFilter(areas, "other", ""), [""], "지역 없음 하나만");
assert.deepEqual(questRegionFilter(areas, "other", "*"), ["웨딩빌리지", ""], "기타는 서버가 알려 준 지역");
assert.equal(questRegionFilter(null, "other", "*"), null, "기타는 개수를 모르면 null");
assert.deepEqual(questRegionFilter(null, "world", "*").slice(0, 3), ["쇼와마을", "버섯신사", "카에데성"], "일본은 세계여행 안");
assert.equal(questAreaOf("쇼와마을"), "world");
assert.equal(questAreaOf("에레브"), "ereve");
assert.equal(questAreaOf("리엔"), "rien");
assert.equal(QUEST_AREAS.length, 11, "큰 지역 11개 + 기타");
// 직업 기준 개수(sql/093): 없으면 전체와 같고, 있으면 지역마다 깰 수 있는 수·그중 깬 수
assert.deepEqual([areas[0].can, areas[0].canDone], [68, 36], "직업 개수가 없으면 전체와 같음");
const jobAreas = questAreas({ "헤네시스": 37, "에레브": 59, "리엔": 38 }, { "헤네시스": 5, "에레브": 2 }, { "헤네시스": 30, "에레브": 0 }, { "헤네시스": 4, "에레브": 2 });
assert.deepEqual(jobAreas.map(a => [a.id, a.total, a.done, a.can, a.canDone]), [["victoria", 37, 5, 30, 4], ["ereve", 59, 2, 0, 0], ["rien", 38, 0, 0, 0]], "못 깨는 지역은 0, 깬 수는 깰 수 있는 수를 넘지 않음");
console.log("quest-regions ok");
