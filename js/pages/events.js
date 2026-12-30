import { events, eventEnded, eventHref } from '../events.js';
import { escapeHtml } from '../format.js';

const art = event => event.icon ? `<img src="${escapeHtml(event.icon)}" alt="" width="100" height="100" />` : `<b class="event-card-glyph" aria-hidden="true">${escapeHtml(event.glyph)}</b>`;

export function render(root) {
  let selected = events.some(event => !eventEnded(event)) ? 'active' : 'ended';
  root.innerHTML = `<section class="event-page"><header class="ym-page-head"><div><span class="ym-chip">EVENT ARCHIVE</span><h1>이벤트</h1><p>지금 즐길 이벤트와 지난 이벤트의 계산기·숙제표를 한곳에서 찾아보세요.</p></div></header><div class="event-tabs" role="tablist" aria-label="이벤트 상태">${[['active','진행 중'],['ended','종료된 이벤트']].map(([id,label])=>`<button type="button" role="tab" id="event-tab-${id}" aria-controls="event-list" data-event-tab="${id}">${label}<span>${events.filter(event=>eventEnded(event)===(id==='ended')).length}</span></button>`).join('')}</div><div class="event-grid" id="event-list" role="tabpanel"></div></section>`;
  const paint = () => {
    root.querySelectorAll('[data-event-tab]').forEach(button=>{const on=button.dataset.eventTab===selected;button.setAttribute('aria-selected',String(on));button.tabIndex=on?0:-1;});
    const list=root.querySelector('#event-list');list.setAttribute('aria-labelledby',`event-tab-${selected}`);
    const shown=events.filter(event=>eventEnded(event)===(selected==='ended'));
    list.innerHTML=shown.map(event=>event.homework&&eventEnded(event)?`<div class="event-card ym-glass is-ended"><span class="event-card-art">${art(event)}</span><div><span class="event-status">종료</span><h2>${escapeHtml(event.label)}</h2><p>${escapeHtml(event.description)}</p><small>${escapeHtml(event.until)}까지 · 숙제표에서 빠졌어요</small></div></div>`:`<a class="event-card ym-glass${eventEnded(event)?' is-ended':''}" href="${escapeHtml(eventHref(event))}"><span class="event-card-art">${art(event)}</span><div><span class="event-status">${eventEnded(event)?'종료':'진행 중'}</span><h2>${escapeHtml(event.label)}</h2><p>${escapeHtml(event.description)}</p><small>${escapeHtml(event.until)}까지${eventEnded(event)?' · 당시 규칙 기준':''}</small><b class="event-card-go">${event.homework?'숙제표 열기':'계산기 열기'} <span aria-hidden="true">↗</span></b></div></a>`).join('')||`<div class="event-empty ym-glass"><span aria-hidden="true">✦</span><h2>지금은 진행 중인 이벤트가 없어요</h2><p>종료된 이벤트 탭에서 지난 계산기를 열어볼 수 있어요.</p><button type="button" class="mo-ghost" data-event-ended>종료된 이벤트 보기</button></div>`;
  };
  root.addEventListener('click',event=>{const tab=event.target.closest('[data-event-tab]');if(tab){selected=tab.dataset.eventTab;paint();}if(event.target.closest('[data-event-ended]')){selected='ended';paint();root.querySelector('#event-tab-ended').focus();}});
  root.addEventListener('keydown',event=>{if(!event.target.matches('[data-event-tab]')||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();selected=event.key==='Home'?'active':event.key==='End'?'ended':selected==='active'?'ended':'active';paint();root.querySelector(`#event-tab-${selected}`).focus();});
  paint();
}
