import { MONSTER_PARK, seoulDate } from './monster-park-calc.js';

// 이벤트를 재개할 때는 계산기의 기간과 규칙을 먼저 확인한다. 종료되어도 주소는 유지한다.
export const events = [
  { id: 'monster-park', label: '몬스터파크 계산기', aliases: ['몬파', '몬스터 파크'], icon: 'img/monster-park.png', until: MONSTER_PARK.end,
    description: '하루 2판 경험치와 목표 레벨까지 필요한 판수·날짜를 계산해요.' },
];
export const eventEnded = (event, now = new Date()) => Boolean(event.until && seoulDate(now) > event.until);
export const eventOf = id => events.find(event => event.id === id);
