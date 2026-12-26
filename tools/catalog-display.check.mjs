import assert from 'node:assert/strict';
import {changeCards} from '../js/catalog-history.js';
import {catalogImage,catalogMonsterImage,isBlankImage,isChaosMonster,monsterImageUrls} from '../js/catalog-image.js';
const html=changeCards([{entity_name:'<script>bad</script>',operation:'UPDATE',changed_at:'2026-10-28T00:00:00Z',changes:{base_options:{before:{attack:33,remaining_upgrades:7},after:{attack:34,remaining_upgrades:7}}}}]);
assert(html.includes('&lt;script&gt;'));assert(!html.includes('<script>'));assert(html.includes('33'));assert(html.includes('34'));assert(!html.includes('남은 강화 횟수'));
assert.equal(catalogImage('javascript:alert(1)'), '');
assert.equal(catalogImage('https://maplestory.io/a.gif'),catalogImage('https://maplestory.io/a.gif'));
assert(catalogImage('https://maplestory.io/a.gif').includes('loading="lazy"'));assert(catalogImage('https://maplestory.io/a.gif').includes('decoding="async"'));
console.log('이력 실제변경필드만 표시·HTML이스케이프·이미지HTTPS/고정URL/지연로딩 통과');

assert.match(catalogMonsterImage({source_id:'8810018',name:'혼테일'}), /img\/horntail.png/);
assert.match(catalogMonsterImage({source_id:'8888889',name:'카오스 자쿰'}), /img\/zakum.png/);
assert.equal(catalogMonsterImage({source_id:'8810018',name:'다른 몬스터'}), '');
assert.equal(catalogMonsterImage({source_id:'9420521',name:'크렉셀(1페이즈)'}), '');
// 원본 그림 우선, 대체 그림은 오류 때 쓰도록 data-fallback 에만(2026-11-16, sql/070)
assert.match(catalogMonsterImage({image_url:'https://a.test/x.png',image_fallback_url:'https://b.test/y.png'}), /data-fallback="https:\/\/b\.test\/y\.png"[^>]*src="https:\/\/a\.test\/x\.png"/);
assert.match(catalogMonsterImage({image_url:null,image_fallback_url:'https://b.test/y.png'}), /is-fallback[^>]*src="https:\/\/b\.test\/y\.png"/);
assert.doesNotMatch(catalogMonsterImage({image_url:'https://a.test/x.png'}), /data-fallback/);
// 원본 그림 API 주소는 move → fly → stand → die1 순서로 시도(2026-11-16 사용자 요청)
const api='https://maplestory.io/api/gms/100/mob/9300063/render/stand?bgColor=';
assert.deepEqual(monsterImageUrls(api),['move','fly','stand','die1'].map(a=>`https://maplestory.io/api/gms/100/mob/9300063/render/${a}?bgColor=`));
assert.deepEqual(monsterImageUrls('https://a.test/x.png'),['https://a.test/x.png']);
assert.deepEqual(monsterImageUrls('javascript:alert(1)'),[]);
const chain=catalogMonsterImage({image_url:api,image_fallback_url:'https://b.test/y.png'});
assert.match(chain,/data-alts="[^"]*render\/fly\?bgColor= [^"]*render\/stand\?bgColor= [^"]*render\/die1\?bgColor="[^>]*data-fallback="https:\/\/b\.test\/y\.png"[^>]*src="[^"]*render\/move\?bgColor="/);
// 2026-11-16 사용자 결정: 원본 주소가 있어도 보스 그림을 먼저 쓴다(혼테일 원본은 빈 그림뿐).
const horntail = catalogMonsterImage({source_id:'8810018',name:'혼테일',image_url:'https://example.com/original.png'});
assert.match(horntail, /img\/horntail.png/);
assert.doesNotMatch(horntail, /original.png/);
assert.match(catalogMonsterImage({source_id:'8810018',name:'다른 몬스터',image_url:'https://example.com/original.png'}), /original.png/);
assert.equal(isChaosMonster('카오스 혼테일'), true);
assert.equal(isChaosMonster('혼테일'), false);
assert.equal(isChaosMonster('카오스혼테일'), false);
assert.equal(isBlankImage({naturalWidth:4,naturalHeight:4}), true);
assert.equal(isBlankImage({naturalWidth:4,naturalHeight:40}), false);
assert.equal(isBlankImage({naturalWidth:96,naturalHeight:80}), false);
assert.equal(isBlankImage({naturalWidth:1,naturalHeight:88}), true, '진진처럼 1px 띠는 빈 그림');
assert.equal(isBlankImage({naturalWidth:88,naturalHeight:2}), true);
assert.equal(isBlankImage({naturalWidth:3,naturalHeight:40}), false, '가는 그림은 그대로');
assert(!catalogMonsterImage({source_id:'8810018',name:'혼테일',image_url:'javascript:alert(1)'}).includes('javascript:'));
console.log('원본 이미지 우선·보스 ID/이름 일치 시 기존 공용 그림·미확인 몬스터 대체 금지 통과');

const {equipmentCard,isEquipment}=await import('../js/catalog-equipment.js');
const card=equipmentCard({item:{name:'<장비>',category:'방어구',required_level:0,shop_sell_price:'9007199254740993'},requirements:[{requirement_key:'str',required_value:0}],jobs:['공용'],stats:[{stat_key:'attack',base_value:0,minimum_value:0,maximum_value:2}]});
assert(isEquipment({category:'방어구'}));assert(!isEquipment({category:'소비'}));
assert(card.includes('&lt;장비&gt;'));assert(card.includes('9,007,199,254,740,993'));assert.equal((card.match(/is-allowed/g)||[]).length,5);
assert(card.includes('<dd>0</dd>'));assert(card.includes('<dd>—<span class="sr-only">미제공</span></dd>'));assert(card.includes('0 ~ 2'));assert(!card.includes('메랜지지'));
assert(!changeCards([{entity_name:'아이템',operation:'UPDATE',changes:{source_url:{before:'https://example.com/before',after:'https://example.com/after'}}}]).includes('example.com'));
console.log('장비 분류·공용 직업·0/미제공 구분·큰 메소 정밀도·범위·수집처 이력 비노출 통과');

assert(isEquipment({category:'Equip'}),'영문 장비 분류도 상세 카드 적용');
const equip=equipmentCard({item:{name:'신문지 투구',category:'Equip',subcategory:'Hat'},stats:[{stat_key:'defense',base_value:3,minimum_value:1,maximum_value:5}]});
assert(equip.includes('모자'));assert(equip.includes('기본값'));assert(equip.includes('가능 범위'));assert(equip.includes('1 ~ 5'));
assert(equip.includes('범위 미제공'));assert(equip.includes('착용 직업 미제공'));
console.log('Equip 장비 누락 회귀·한글 분류·기본값/범위 구분·미제공 안내 통과');

const duplicateDetails=equipmentCard({item:{name:'장비',category:'장비'},attributes:[{attribute_name:'REQ JOB',value_text:'공용'},{attribute_name:'상점가',value_text:'500메소'},{attribute_name:'level',value_text:'50'}]});
assert(!duplicateDetails.includes('<details'),'추가 정보가 전부 중복이면 영역 제거');
const uniqueDetails=equipmentCard({item:{name:'장비',category:'장비'},attributes:[{attribute_name:'GENDER',value_text:'공용'},{attribute_name:'특수 효과',value_text:'설명 <효과>'}]});
assert(uniqueDetails.includes('<details'));assert(uniqueDetails.includes('특수 효과'));assert(uniqueDetails.includes('설명 &lt;효과&gt;'));assert(!uniqueDetails.includes('<dt>GENDER</dt>'));
console.log('중복 추가정보 숨김·별도 속성 보존/이스케이프 통과');

const descriptionCard=equipmentCard({item:{name:'검증 장비',category:'장비',description:'직접 보완한 설명\n다음 줄 <script>',effect_description:'공개 효과'}});
assert(descriptionCard.includes('직접 보완한 설명\n다음 줄 &lt;script&gt;'));
assert(descriptionCard.includes('공개 효과'));assert(!descriptionCard.includes('<script>'));
assert(!equipmentCard({item:{name:'빈 설명',category:'장비',description:'  '}}).includes('equipment-description'));
console.log('장비 공개 설명/효과 표시·줄바꿈·이스케이프·빈 영역 숨김 통과');

const {itemEditForm}=await import('../js/catalog-item-editor.js');
const editForm=itemEditForm({name:'<장비>',description:'</textarea><script>bad</script>',base_options:{attack:0},requirements:{fame:0}});
assert(!editForm.includes('<script>'));assert(editForm.includes('&lt;/textarea&gt;'));assert(editForm.includes('value="0"'));assert(!editForm.includes('name="review_note"'));
console.log('상세 수정폼 HTML 이스케이프·0 보존·비공개 메모 입력 제외 통과');

const growthCard=equipmentCard({item:{name:'성장장비',category:'장비',level_up_count:3,attack_speed_label:'빠름'},stats:[{stat_key:'hp',base_value:100},{stat_key:'hp_percent',base_value:5,minimum_value:3,maximum_value:7},{stat_key:'mp_percent',base_value:10}]});
assert(growthCard.includes('레벨업 가능 횟수'));assert(growthCard.includes('3회'));assert(growthCard.includes('+100'));assert(growthCard.includes('+5%'));assert(growthCard.includes('3% ~ 7%'));assert(growthCard.includes('+10%'));assert(growthCard.includes('빠름'));assert(!growthCard.includes('빠름 ('));
assert(equipmentCard({item:{name:'성장불가',category:'장비',level_up_count:0}}).includes('0회'));
assert(!equipmentCard({item:{name:'미확인',category:'장비'}}).includes('레벨업 가능 횟수'));
console.log('장비 성장0/미제공 구분·HP 고정/퍼센트 분리·퍼센트 범위·등급공속 숫자추정없음 통과');

assert(growthCard.indexOf("레벨업 가능 횟수")>growthCard.indexOf("+10%"),"성장 횟수는 모든 옵션 아래");
assert(growthCard.includes("equipment-stat is-growth"),"성장 전용 색상 클래스");
