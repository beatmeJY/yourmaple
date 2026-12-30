import { MONSTER_PARK, seoulDate } from './monster-park-calc.js';
import { routePath } from './route-url.js';

// 이벤트를 재개할 때는 계산기의 기간과 규칙을 먼저 확인한다. 종료되어도 주소는 유지한다.
export const events = [
  { id: 'monster-park', label: '몬스터파크 계산기', aliases: ['몬파', '몬스터 파크'], icon: 'img/monster-park.png', until: MONSTER_PARK.end,
    description: '하루 2판 경험치와 목표 레벨까지 필요한 판수·날짜를 계산해요.' },
  // 숙제표에 들어 있는 이벤트는 계산기 화면 없이 숙제표로 보낸다. 끝나는 날은 homework-calc.js 의 기간과 같아야 한다(events.check.mjs).
  { id: 'christmas-2026', label: '크리스마스 이벤트 숙제', aliases: ['크리스마스', '특제 소다', '견장', '산타'], icon: 'img/christmas-2026/shoulder.png', until: '2027-01-06', homework: '크리스마스',
    description: '특제 소다·크리스마스 견장·견장 전용 혼줌을 다시 받을 수 있는 시각을 캐릭터마다 챙겨요.' },
  { id: 'golden-temple-2026', label: '황금사원 골든 티켓 숙제', aliases: ['황금사원', '골든 티켓', '재활용 티켓'], glyph: '🎫', until: '2027-01-31', homework: '황금사원',
    description: '하루 2장 받는 골든 티켓을 체크하고, 티켓이 사라지기까지 남은 시간을 봐요.' },
];
/** 자기 화면이 있는 이벤트(계산기). 숙제표 이벤트는 메뉴 주소를 갖지 않는다. */
export const eventPages = events.filter(event => !event.homework);
export const eventHref = event => (event.homework ? '/homework/?tab=seasonal' : routePath(event.id));
export const eventEnded = (event, now = new Date()) => Boolean(event.until && seoulDate(now) > event.until);
export const eventOf = id => events.find(event => event.id === id);
