import assert from "node:assert/strict";
import { mapMatch, markName, searchMaps } from "./map-quick-search.js";

// 운영 맵 이름 일부(2026-12-18 공개 읽기)
const maps = [
  [270020100, "망각의 길1", "시간의신전"], [270020200, "망각의 길2", "시간의신전"], [270020210, "망각 속 쉼터2", "시간의신전"],
  [270020300, "망각의 길3", "시간의신전"], [270020211, "망각의 길12", "시험"], [800020400, "일본: 망각의숲", "버섯신사"],
  [211040300, "얼음 골짜기2", "엘나스"], [211040000, "얼음 골짜기", "엘나스"], [100000000, "헤네시스", "헤네시스"],
  [105040300, "슬리피우드", "슬리피우드"], [220060400, "뒤틀린 회랑", "루디브리엄성"], [101000000, "엘리니아", "엘리니아"],
].map(([source_id, name, street_name]) => ({ source_id, name, street_name }));
const top = (query, n = 3) => searchMaps(maps, query, n).map((item) => item.map.name);

// 줄임말: 망2 → 망각의 길2 (쉼터2·길12보다 먼저)
assert.equal(top("망2")[0], "망각의 길2");
assert.ok(top("망2", 4).indexOf("망각의 길12") > top("망2", 4).indexOf("망각 속 쉼터2"), "숫자가 통째로 같은 맵 먼저");
assert.equal(top("망길3")[0], "망각의 길3");
assert.equal(top("망쉼2")[0], "망각 속 쉼터2");
assert.equal(top("얼골2")[0], "얼음 골짜기2");
assert.equal(top("얼골")[0], "얼음 골짜기", "숫자를 안 적으면 짧은 이름 먼저");
// 띄어쓰기 무시·그대로 들어 있음·시작
assert.equal(top("망각의길 2")[0], "망각의 길2");
assert.equal(top("회랑")[0], "뒤틀린 회랑");
assert.equal(top("헤네")[0], "헤네시스");
// 맵 번호·같은 이름은 맨 앞
assert.equal(top("105040300")[0], "슬리피우드");
assert.equal(mapMatch(maps[8], "헤네시스").rank, 0);
// 지역 이름으로도 찾지만 이름이 맞는 맵보다 뒤
assert.ok(top("엘나스", 5).includes("얼음 골짜기"));
// 안 맞으면 없음
assert.deepEqual(top("ㅋㅋㅋ"), []);
assert.deepEqual(searchMaps(maps, "  "), []);
assert.equal(mapMatch(maps[0], "길망"), null, "글자 순서가 다르면 아님");

// 맞은 글자 표시(띄어쓰기 자리는 건너뜀)
const marked = markName("망각의 길2", mapMatch(maps[1], "망2").positions);
assert.deepEqual(marked.filter((part) => part.hit).map((part) => part.char), ["망", "2"]);
assert.equal(marked.map((part) => part.char).join(""), "망각의 길2");

console.log("map-quick-search check ok");
