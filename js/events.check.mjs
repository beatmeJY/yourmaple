import assert from 'node:assert/strict';
import {events,eventOf,eventEnded,eventPages,eventHref} from './events.js';
import {seasonalHomework} from './homework-calc.js';
import {MONSTER_PARK} from './monster-park-calc.js';
const park=eventOf('monster-park');assert.equal(park.until,MONSTER_PARK.end);assert.equal(new Set(events.map(e=>e.id)).size,events.length);
assert.equal(eventEnded(park,new Date('2026-11-30T14:59:59Z')),false,'서울 종료일 당일까지 진행');
assert.equal(eventEnded(park,new Date('2026-11-30T15:00:00Z')),true,'서울 자정 이후 종료');
assert.equal(eventEnded({...park,until:'2027-01-31'},new Date('2026-12-09T00:00:00Z')),false,'기간 변경 시 재개');
assert.equal(eventEnded({id:'permanent'},new Date('2026-12-09T00:00:00Z')),false);
assert.ok(park.aliases.includes('몬파'));
// 숙제표 이벤트: 보관함의 끝나는 날과 숙제표에서 빠지는 시각이 같다.
for(const event of events.filter(e=>e.homework)){
  const lastDay=Date.parse(`${event.until}T23:59:59+09:00`);
  const listed=now=>seasonalHomework(now).some(task=>task.event===event.homework);
  assert.equal(listed(lastDay),true,`${event.label} 마지막 날`);assert.equal(listed(lastDay+1000),false,`${event.label} 다음 날`);
  assert.equal(eventEnded(event,new Date(lastDay)),false);assert.equal(eventEnded(event,new Date(lastDay+1000)),true);
  assert.equal(eventHref(event),'/homework/?tab=seasonal');assert.ok(!eventPages.includes(event));
}
assert.deepEqual([...new Set(seasonalHomework(Date.parse('2026-12-30T12:00:00+09:00')).map(t=>t.event))].sort(),events.filter(e=>e.homework).map(e=>e.homework).sort(),'진행 중인 숙제 이벤트는 보관함에도 있다');
assert.equal(eventHref(park),'/monster-park/');
console.log('이벤트: 서울 날짜 경계·종료 후 보존·기간 변경 재개·식별자/별칭 통과');

const {readFileSync}=await import("node:fs");
assert.match(readFileSync(new URL("../monster-park/index.html",import.meta.url),"utf8"),/<script type="module" src="\.\/js\/main\.js"><\/script>/,"종료 후에도 앱을 실행");
