import assert from 'node:assert/strict';
import {events,eventOf,eventEnded} from './events.js';
import {MONSTER_PARK} from './monster-park-calc.js';
const park=eventOf('monster-park');assert.equal(park.until,MONSTER_PARK.end);assert.equal(new Set(events.map(e=>e.id)).size,events.length);
assert.equal(eventEnded(park,new Date('2026-11-30T14:59:59Z')),false,'서울 종료일 당일까지 진행');
assert.equal(eventEnded(park,new Date('2026-11-30T15:00:00Z')),true,'서울 자정 이후 종료');
assert.equal(eventEnded({...park,until:'2027-01-31'},new Date('2026-12-09T00:00:00Z')),false,'기간 변경 시 재개');
assert.equal(eventEnded({id:'permanent'},new Date('2026-12-09T00:00:00Z')),false);
assert.ok(park.aliases.includes('몬파'));
console.log('이벤트: 서울 날짜 경계·종료 후 보존·기간 변경 재개·식별자/별칭 통과');

const {readFileSync}=await import("node:fs");
assert.match(readFileSync(new URL("../monster-park/index.html",import.meta.url),"utf8"),/<script type="module" src="\.\/js\/main\.js"><\/script>/,"종료 후에도 앱을 실행");
