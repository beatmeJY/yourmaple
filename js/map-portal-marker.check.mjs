import assert from 'node:assert/strict';import {portalMarkerHtml} from './map-portal-marker.js';
assert.equal(portalMarkerHtml(null),'');assert.equal(portalMarkerHtml({x:Infinity,y:0}),'');assert.equal(portalMarkerHtml({x:-1,y:10}),'');
assert.match(portalMarkerHtml({x:5,y:5},'entry'),/data-route-entry/);assert.match(portalMarkerHtml({x:5,y:5},'entry'),/is-left is-below/);assert.match(portalMarkerHtml({x:95,y:95},'next'),/is-right/);assert.match(portalMarkerHtml({x:50,y:50},'both'),/도착 · 다음 이동/);assert.match(portalMarkerHtml({x:50,y:50},'both'),/data-route-entry data-route-portal/);assert.match(portalMarkerHtml({x:50,y:50},'next','start'),/is-start[^>]*>.*출발/);assert.match(portalMarkerHtml({x:50,y:50},'entry','goal'),/is-goal[^>]*>.*도착!/);assert.doesNotMatch(portalMarkerHtml({x:50,y:50},'entry','start'),/is-start|출발/);assert.match(portalMarkerHtml({x:50,y:50},'entry'),/들어온 곳/);console.log('포탈 표식: 출발/도착 강조, 도착/다음/겹침 구분·모서리·미확인 좌표 숨김 통과');
// 교통 NPC 표시: 글자를 바꿔 주고, 글자는 이스케이프한다.
{
  const html=portalMarkerHtml({x:50,y:50},'next','','NLC 택시 클릭');
  assert(html.includes('NLC 택시 클릭')&&html.includes('aria-label="NLC 택시 클릭"'));
  assert(!portalMarkerHtml({x:50,y:50},'next','','<b>').includes('<b><b>'));
}
