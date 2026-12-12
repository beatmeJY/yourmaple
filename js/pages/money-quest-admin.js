import { canReviewCatalog, reviewError } from "../catalog-review.js";
import { catalogRpc } from "../catalog-api.js";
import { escapeHtml } from "../format.js";
import { loadRecommendations, saveRecommendation } from "../money-quest-recommendations.js";
import { notify } from "../toast.js";

export async function render(root) {
  root.innerHTML = '<p class="empty">운영 권한을 확인하고 있어요.</p>';
  if (!await canReviewCatalog()) { if(root.isConnected) root.innerHTML='<p class="empty">운영자만 추천을 관리할 수 있어요.</p>'; return; }
  if(!root.isConnected) return;
  root.innerHTML = `<section class="mq-page"><header class="mq-head"><div><h1>추천 퀘스트 관리</h1><p>공용 추천 목록이에요. 체크하고 저장하면 모든 사용자에게 표시돼요.</p></div><a class="ym-chip" href="/money-quests/">돈 되는 퀘스트로</a></header>
    <div class="mq-tools ym-glass"><label class="mq-find-box"><span class="ym-search-icon" aria-hidden="true"></span><input type="search" data-query placeholder="퀘스트 이름으로 검색" aria-label="추천할 퀘스트 검색" /></label><label class="ym-chip"><input type="checkbox" data-only checked /> 등록된 추천만</label><button type="button" class="ym-chip" data-refresh>다시 불러오기</button></div>
    <p role="status" data-status></p><div class="mq-admin-list" data-admin-list></div>
    <nav class="mq-rec-head" aria-label="추천 검색 페이지"><button type="button" class="ym-chip" data-prev>이전</button><span data-page></span><button type="button" class="ym-chip" data-next>다음</button></nav></section>`;
  let records = new Map(), rows = [], page = 0, total = 0, loadId = 0, timer = 0;
  const drafts = new Map(), busy = new Set();
  const box=root.querySelector('[data-admin-list]'), status=root.querySelector('[data-status]');
  const note=message=>{status.textContent=message;};
  const draftOf=q=> {
    const sid=Number(q.source_id ?? q.quest_source_id);
    if(!drafts.has(sid)) {const r=records.get(sid);drafts.set(sid,{quest_source_id:sid,enabled:r?.enabled ?? false,note:r?.note ?? '',sort_order:r?.sort_order ?? 100,revision:r?.revision ?? 0});}
    return drafts.get(sid);
  };
  const paint=()=>{
    box.innerHTML=rows.length ? rows.map(q=>{
      const d=draftOf(q),sid=d.quest_source_id;
      return `<article class="mq-admin-card ym-glass" data-rec-row="${sid}"><header><label class="mq-admin-check"><input type="checkbox" data-enabled="${sid}"${d.enabled?' checked':''}${busy.has(sid)?' disabled':''} /><span><b>${escapeHtml(q.name)}</b><small>Lv.${escapeHtml(q.min_level ?? '—')}${q.region?' · '+escapeHtml(q.region):''}</small></span></label><a class="ym-chip" href="/quests/${sid}/">상세</a></header><div class="mq-admin-fields"><label>추천 이유<input data-note="${sid}" maxlength="300" value="${escapeHtml(d.note)}" placeholder="보상·선행 조건 등 간단한 안내" /></label><label>표시 순서<input type="number" data-order="${sid}" min="0" max="10000" step="1" value="${escapeHtml(d.sort_order)}" /></label><button type="button" class="ym-chip" data-save-rec="${sid}"${busy.has(sid)?' disabled':''}>${busy.has(sid)?'저장 중…':'저장'}</button></div><small>${records.get(sid)?.enabled ? '현재 공개 추천' : records.has(sid) ? '현재 추천 제외' : '아직 미등록'} · 개인 목록의 수익·시간은 바꾸지 않아요.</small></article>`;
    }).join('') : '<p class="empty">해당하는 퀘스트가 없어요. “등록된 추천만”을 끄고 검색해 보세요.</p>';
    root.querySelector('[data-page]').textContent=`${page+1} / ${Math.max(1,Math.ceil(total/24))}`;
    root.querySelector('[data-prev]').disabled=page===0;
    root.querySelector('[data-next]').disabled=(page+1)*24>=total;
  };
  const load=async()=>{
    const id=++loadId; note('목록을 불러오는 중이에요.');
    const rec=await loadRecommendations(true);
    if(id!==loadId || !root.isConnected)return;
    if(rec.error){note(rec.ready ? reviewError(rec.error) : '추천 관리 설치가 필요해요. SQL117을 실행해 주세요.');return;}
    records=new Map(rec.rows.map(r=>[Number(r.quest_source_id),r]));
    const query=root.querySelector('[data-query]').value.trim();
    if(root.querySelector('[data-only]').checked){
      const filtered=rec.rows.filter(r=>!query||r.name.includes(query));total=filtered.length;rows=filtered.slice(page*24,page*24+24);
    } else {
      const result=await catalogRpc('catalog_search_quests',{p_query:query,p_region:'',p_level:null,p_page:page});
      if(id!==loadId || !root.isConnected)return;
      if(result.error){note(reviewError(result.error));return;}
      rows=result.data?.rows || [];total=result.data?.total || 0;
    }
    note(`${total}개 퀘스트 · 체크는 저장한 뒤 반영돼요.`);paint();
  };
  root.addEventListener('input',event=>{
    const el=event.target;
    if(el.matches('[data-query]')){clearTimeout(timer);++loadId;page=0;timer=setTimeout(load,220);return;}
    if(el.matches('[data-note]')) drafts.get(Number(el.dataset.note)).note=el.value;
    if(el.matches('[data-order]')) drafts.get(Number(el.dataset.order)).sort_order=el.value;
  });
  root.addEventListener('change',event=>{
    const el=event.target;
    if(el.matches('[data-only]')){page=0;void load();}
    if(el.matches('[data-enabled]')) drafts.get(Number(el.dataset.enabled)).enabled=el.checked;
  });
  root.addEventListener('click',async event=>{
    if(event.target.closest('[data-refresh]')){drafts.clear();await load();return;}
    if(event.target.closest('[data-prev]')){page=Math.max(0,page-1);await load();return;}
    if(event.target.closest('[data-next]')){page++;await load();return;}
    const button=event.target.closest('[data-save-rec]');if(!button)return;
    const sid=Number(button.dataset.saveRec),d=drafts.get(sid);if(!d||busy.has(sid))return;
    const order=Number(d.sort_order);
    if(!Number.isInteger(order)||order<0||order>10000||String(d.sort_order).trim()===''){note('표시 순서는 0~10000 사이 정수로 적어 주세요.');return;}
    busy.add(sid);button.disabled=true;
    const result=await saveRecommendation({...d,sort_order:order});
    busy.delete(sid);if(!root.isConnected)return;
    if(result.error){button.disabled=false;note(reviewError(result.error));return;}
    records.set(sid,{...records.get(sid),...result.data});drafts.set(sid,{...d,...result.data});
    note('저장했습니다. 추천 화면에 반영됐어요.');notify('추천 목록을 저장했어요.','success');paint();
  });
  await load();
}
