-- 114: 퀘스트 목록 "메랜 퀘스트만" 거르기(2026-12-10 사용자 요청: 에반·아란·듀얼블레이드는 아직 메이플랜드에 없음).
-- 메이플랜드에 있는 직업 = 모험가(초보자 0, 전사·마법사·궁수·도적·해적의 1~4차, 듀얼블레이드 430번대·캐논슈터 501/530번대 제외),
--   시그너스 기사단(1000~1599), 배틀메이지(3000, 3200번대). 아란·에반·와일드헌터·메카닉 등은 아직 없음.
-- 퀘스트 직업 칸이 있으면 그중 하나라도 위 직업이면 메랜 퀘스트, 하나도 없으면 아님. 칸이 비었으면 리엔(아란 지역)만 아님.
-- 103 의 catalog_quest_board 에 p_mapleland(기본 false = 예전과 같음)만 더했다. 인자 7개 함수는 지우고 8개로 바꾼다(이름 인자 호출이 헷갈리지 않게).
-- 103 이후 실행, 여러 번 실행해도 같다. 이 파일 뒤에 103 을 다시 실행하면 7개 함수가 다시 생기니 114 도 다시 실행한다.
begin;

do $$ begin
  if not exists (select 1 from catalog_import_private.completed_migrations where name = '103_quest_board_conditions') then
    raise exception '먼저 sql/103_quest_board_conditions.sql 을 실행해 주세요.';
  end if;
end $$;

create or replace function public.catalog_quest_in_mapleland(p_jobs integer[], p_region text)
returns boolean language sql immutable set search_path='' as $$
  select case when cardinality(coalesce(p_jobs, '{}'::integer[])) = 0 then coalesce(p_region, '') <> '리엔'
    else exists (select 1 from unnest(p_jobs) j where j = 0 or j between 100 and 422 or (j between 500 and 522 and j <> 501)
      or j between 1000 and 1599 or j = 3000 or j between 3200 and 3299) end
$$;
revoke all on function public.catalog_quest_in_mapleland(integer[], text) from public;
grant execute on function public.catalog_quest_in_mapleland(integer[], text) to anon, authenticated;

drop function if exists public.catalog_quest_board(text,text[],integer,integer,uuid,text,boolean);
create or replace function public.catalog_quest_board(p_query text default '', p_regions text[] default null, p_level integer default null,
  p_page integer default 0, p_character_id uuid default null, p_status text default 'all', p_my_job boolean default true,
  p_mapleland boolean default false)
returns jsonb language sql stable security invoker set search_path='' as $$
 with q as (
  select btrim(coalesce(p_query,'')) raw, lower(regexp_replace(coalesce(p_query,''),'\s+','','g')) norm,
   case when cardinality(p_regions) > 0 then p_regions end regions,
   case when p_level between 1 and 300 then p_level end lv,
   case when p_status in ('todo','done') then p_status else 'all' end status,
   public.catalog_quest_character_jobs(p_character_id) ids
 ), base as (
  select t.source_id, t.min_level, coalesce(m.root, t.source_id) grp, m.first_id, coalesce(m.step, 0) step, coalesce(s.region,'') shown_region,
   exists(select 1 from public.character_catalog_quests c where p_character_id is not null and c.character_id=p_character_id and c.quest_source_id=t.source_id) done,
   public.catalog_quest_hit(t, q.raw, q.norm, q.lv) hit,
   public.catalog_quest_for_job(t, q.ids) ok
  from public.catalog_quests t cross join q
  left join public.catalog_quest_chain_members m on m.source_id=t.source_id
  left join public.catalog_quests s on s.source_id = coalesce(m.first_id, t.source_id)
  -- 114: 메랜 퀘스트만이면 아직 없는 직업 전용 퀘스트를 개수·목록 모두에서 뺀다.
  where not coalesce(p_mapleland, false) or public.catalog_quest_in_mapleland(t.jobs, t.region)
 ), shown as (
  -- 목록에 넣을 퀘스트: 직업을 알고 p_my_job 이면 그 직업이 깰 수 있는 것만.
  select b.* from base b, q where not (coalesce(p_my_job, true) and q.ids is not null) or b.ok
 ), grouped as (
  select b.grp, count(*) n, count(*) filter (where b.done) done_n, count(*) filter (where b.hit) hit_n, count(*) filter (where b.hit and b.done) hit_done,
   min(b.min_level) lo, max(b.min_level) hi, max(b.first_id) first_id, bool_or(b.first_id is not null) chained, bool_or(b.ok) ok
  from shown b group by b.grp
 ), items as (
  select g.*, f.source_id f_sid, f.name f_name, f.min_level f_level, coalesce(f.region,'') shown_region
  from grouped g join public.catalog_quests f on f.source_id = coalesce(g.first_id, g.grp)
  where g.hit_n > 0
 ), filtered as (
  select i.* from items i, q
  where (q.regions is null or i.shown_region = any(q.regions))
    and (q.status='all' or (q.status='done' and i.done_n = i.n) or (q.status='todo' and i.done_n < i.n))
 ), page as (
  select f.*, row_number() over (order by (select array_position(q.regions, f.shown_region) from q) nulls last,
     f.f_level nulls last, f.shown_region, f.f_name, f.f_sid) rn
  from filtered f order by rn
  limit 24 offset greatest(0, least(coalesce(p_page,0),10000))*24
 ) select jsonb_build_object(
  'rows', coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'source_id',t.source_id,'name',t.name,'min_level',t.min_level,'max_level',t.max_level,
     'jobs',to_jsonb(t.jobs),'reward_exp',t.reward_exp,'reward_meso',t.reward_meso,'region',t.region,'start_npc',t.start_npc,
     'condition_count',jsonb_array_length(t.conditions),'reward_count',jsonb_array_length(t.reward_items),
     'conditions',(select coalesce(jsonb_agg(x),'[]') from (select x from jsonb_array_elements(t.conditions) x limit 6) s),
     'rewards',(select coalesce(jsonb_agg(x),'[]') from (select x from jsonb_array_elements(t.reward_items) x limit 4) s),
     'chain',cardinality(t.prerequisites)+cardinality(t.next_quests)>0,'done',p.done_n = p.n,'ok',p.ok)
     || case when p.chained then jsonb_build_object('chain_root',p.grp,'chain_size',p.n,'chain_done',p.done_n,'chain_hits',p.hit_n,'chain_hit_done',p.hit_done,
       'chain_levels',jsonb_build_array(p.lo,p.hi),
       'next',(select jsonb_build_object('source_id',x.source_id,'name',x.name,'min_level',x.min_level,'region',x.region)
               from shown b join public.catalog_quests x on x.source_id=b.source_id where b.grp=p.grp and not b.done
               order by b.step, b.min_level nulls last, b.source_id limit 1)) else '{}'::jsonb end
     order by p.rn) from page p join public.catalog_quests t on t.source_id=p.f_sid),'[]'),
  'total', (select count(*) from filtered),
  'regions', coalesce((select jsonb_object_agg(shown_region, n) from (select shown_region, count(*) n from base where hit group by shown_region) s),'{}'),
  'done_regions', coalesce((select jsonb_object_agg(shown_region, n) from (select shown_region, count(*) n from base where hit and done group by shown_region) s),'{}'),
  'job_known', (select ids is not null from q),
  'job_regions', case when (select ids is not null from q) then coalesce((select jsonb_object_agg(shown_region, n) from (select shown_region, count(*) n from base where hit and ok group by shown_region) s),'{}') end,
  'job_done_regions', case when (select ids is not null from q) then coalesce((select jsonb_object_agg(shown_region, n) from (select shown_region, count(*) n from base where hit and ok and done group by shown_region) s),'{}') end,
  'job_total', case when (select ids is not null from q) then (select count(*) from base where ok) end,
  'job_done', case when (select ids is not null from q) then (select count(*) from base where ok and done) end,
  'revision', (select revision from public.catalog_revision where singleton))
$$;
revoke all on function public.catalog_quest_board(text,text[],integer,integer,uuid,text,boolean,boolean) from public;
grant execute on function public.catalog_quest_board(text,text[],integer,integer,uuid,text,boolean,boolean) to anon, authenticated;

insert into catalog_import_private.completed_migrations(name) values ('114_quest_board_mapleland') on conflict do nothing;
commit;
