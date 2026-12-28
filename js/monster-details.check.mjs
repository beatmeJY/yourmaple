import assert from 'node:assert/strict';
import {neededMonsterAccuracy,accuracyPerLevel,monsterCombatFacts} from './monster-details.js';
assert.equal(neededMonsterAccuracy({level:10,required_accuracy:0},10),0);
// 옛 공식 (55 + 2×차이) × 회피 ÷ 15 — 저장값 = 회피 × 3.666 (참고 표와 같은 값)
const toad={level:28,required_accuracy:43.992}; // 두꺼비, 회피 12
assert.ok(Math.abs(accuracyPerLevel(toad)-1.6)<1e-9);
assert.equal(neededMonsterAccuracy(toad,28),44);
assert.equal(neededMonsterAccuracy(toad,23),52); // (55+10)×12/15 = 52
assert.equal(neededMonsterAccuracy(toad,40),44); // 레벨이 높으면 그대로
const zakum={level:140,required_accuracy:43.992}; // 자쿰1 회피 12
assert.equal(neededMonsterAccuracy(zakum,120),Math.ceil((55+40)*12/15));
const pap={level:125,required_accuracy:146.64}; // 파풀라투스 회피 40
assert.equal(neededMonsterAccuracy(pap,120),Math.ceil((55+10)*40/15)); // 174
assert.equal(neededMonsterAccuracy({level:10,required_accuracy:0},1),0); // 회피 0 은 늘 0
assert.equal(neededMonsterAccuracy({level:10,required_accuracy:null,accuracy_per_level:1},10),null);
assert.equal(neededMonsterAccuracy({level:10,required_accuracy:30,accuracy_per_level:2},9),32);
assert.equal(neededMonsterAccuracy({level:50,accuracy_reference_level:40,required_accuracy:30},40),30);
const html=monsterCombatFacts({level:10,required_accuracy:0,mp:0,physical_attack:12,movement_speed:-65,meso_value:7.5});
assert(html.includes('Lv.10 필요 명중'));assert(html.includes('<dd>0</dd>'));assert(html.includes('-65'));assert(html.includes('7.5'));assert(html.includes('미제공'));assert(!html.includes('source_data'));
const mine=monsterCombatFacts({level:42,required_accuracy:43.992,mp:1},40);
assert(mine.includes('Lv.42 필요 명중'));assert(mine.includes('Lv.40 필요 명중'));assert(mine.includes('<dd data-my-accuracy>48</dd>'));assert(mine.includes('1레벨마다 +1.6'));
assert(monsterCombatFacts({level:42,required_accuracy:43.992}).includes('data-focus-my-level'));
assert(monsterCombatFacts({level:42,required_accuracy:null},40).includes('<dd data-my-accuracy><span class="mo-muted">미제공</span>'));
console.log('몬스터 전투정보0/음수/소수/미제공·옛 명중 공식 레벨 차이·기준레벨 적용 통과');
