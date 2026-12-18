"""공개 퀘스트·NPC의 상세 HTML과 목록 링크를 만든다. 개인 기록은 읽지 않는다."""
import pathlib, re
from build_catalog_pages import config, fetch_all, shell, write, fmt, e, SITE, clean_text


def load_public():
    url, key = config()
    quests = fetch_all(url, key, 'catalog_quests',
        'source_id,name,min_level,max_level,jobs,reward_exp,reward_meso,reward_fame,start_npc,end_npc,region,start_text,conditions,reward_method,reward_items,prerequisites,next_quests', 'source_id.asc')
    npcs = fetch_all(url, key, 'catalog_npcs', 'source_id,name', 'source_id.asc')
    if not quests or not npcs:
        raise SystemExit('공개 퀘스트·NPC가 비어 있어 검색 페이지 배포를 멈춥니다.')
    return quests, npcs


def build(out, quests, npcs):
    out = pathlib.Path(out)
    quest_ids = {str(q['source_id']) for q in quests}
    npc_ids = {str(n['source_id']) for n in npcs}
    names = {'quests': {str(q['source_id']): q['name'] for q in quests}, 'npcs': {str(n['source_id']): n['name'] for n in npcs}}
    urls = []
    def links(ids, folder):
        valid = quest_ids if folder == 'quests' else npc_ids
        return ''.join(f'<a href="/{folder}/{int(i)}/">{e(names[folder][str(i)])}</a> ' for i in ids if str(i) in valid)
    for q in quests:
        sid, name = str(int(q['source_id'])), q['name']
        facts = [('시작 레벨', q.get('min_level')), ('최대 레벨', q.get('max_level')),
                 ('보상 경험치', q.get('reward_exp')), ('보상 메소', q.get('reward_meso')), ('보상 인기도', q.get('reward_fame'))]
        body = f'<h1>{e(name)}</h1><p>메랜·메이플랜드 {e(q.get("region") or "")} 퀘스트 조건과 보상입니다.</p><dl class="mon-stats">'
        body += ''.join(f'<div><dt>{e(k)}</dt><dd>{e(fmt(v))}</dd></div>' for k,v in facts if v is not None) + '</dl>'
        for label, key in [('시작 NPC','start_npc'),('완료 NPC','end_npc')]:
            n=q.get(key) or {}; nid=str(n.get('id') or '')
            text=e(n.get('n') or '미제공')
            body += f'<p>{label}: ' + (f'<a href="/npcs/{nid}/">{text}</a>' if nid in npc_ids else text) + '</p>'
        if q.get('jobs'): body += '<p>직업 제한이 있는 퀘스트입니다. 상세 화면에서 해당 직업의 진행 가능 여부를 확인하세요.</p>'
        body += f'<p>{e(clean_text(q.get("start_text") or ""))}</p>'
        for title,key in [('완료 조건','conditions'),('아이템 보상','reward_items')]:
            rows=q.get(key) or []
            if rows:
                body += f'<h2>{title}</h2><ul>' + ''.join(f'<li>{e(str(x.get("n") or x.get("i") or x.get("m") or "조건"))} × {e(fmt(x.get("c",1)))}</li>' for x in rows) + '</ul>'
        methods={'random':'표시된 후보 중 무작위 보상이 포함됩니다.', 'select':'표시된 후보 중 선택 보상이 포함됩니다.'}
        if q.get('reward_method') in methods: body += f'<p>{methods[q["reward_method"]]}</p>'
        body += '<h2>연결 퀘스트</h2><nav class="feature-nav">' + links(q.get('prerequisites') or [],'quests') + links(q.get('next_quests') or [],'quests') + '</nav>'
        body += '<p><a href="/quests/">전체 퀘스트 찾기</a></p>'
        url=f'{SITE}/quests/{sid}/';urls.append(url)
        write(out,'quests',sid,shell(title=f'메랜 {name} — 조건·보상 | 메이플랜드 퀘스트',desc=f'메이플랜드 {name} 퀘스트의 레벨 조건, 시작 NPC, 완료 조건과 보상을 확인하세요.',keywords=f'메랜, 메이플랜드, {name}, 퀘스트',url=url,crumb_label='퀘스트 정보',crumb_href='/quests/',name=name,body=body,kind='퀘스트'))
    for n in npcs:
        sid,name=str(int(n['source_id'])),n['name']
        related=[q for q in quests if any(str((q.get(k) or {}).get('id'))==sid for k in ['start_npc','end_npc'])]
        body=f'<h1>{e(name)}</h1><p>메랜·메이플랜드 NPC {e(name)}의 관련 퀘스트입니다.</p><nav class="feature-nav">'
        body+=''.join(f'<a href="/quests/{int(q["source_id"])}/">{e(q["name"])}</a>' for q in related)+'</nav><p><a href="/npcs/">NPC 검색</a></p>'
        url=f'{SITE}/npcs/{sid}/';urls.append(url)
        write(out,'npcs',sid,shell(title=f'메랜 {name} — NPC·관련 퀘스트 | 메이플랜드',desc=f'메이플랜드 NPC {name}의 정보와 관련 퀘스트를 확인하세요.',keywords=f'메랜, 메이플랜드, {name}, NPC',url=url,crumb_label='NPC 정보',crumb_href='/npcs/',name=name,body=body,kind='NPC'))
    for folder,rows in [('quests',quests),('npcs',npcs)]:
        p=out/folder/'index.html'
        if p.exists():
            text=p.read_text();nav='<nav class="feature-nav" aria-label="전체 목록">'+''.join(f'<a href="/{folder}/{int(r["source_id"])}/">{e(r["name"])}</a>' for r in rows)+'</nav>'
            p.write_text(text.replace('</main>',nav+'</main>'))
    p=out/'sitemap.xml'
    if not p.exists(): return
    text=p.read_text()
    text=re.sub(r'\s*<url><loc>https://yourmaple\.kr/(?:quests|npcs)/[^<]+/</loc></url>','',text)
    p.write_text(text.replace('</urlset>',''.join(f'\n  <url><loc>{url}</loc></url>' for url in urls)+'\n</urlset>'))
    print(f'퀘스트 {len(quests)}개 · NPC {len(npcs)}개 검색 페이지 생성')
