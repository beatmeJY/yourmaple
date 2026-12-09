-- 058 이후 전체 실행. 공개본과 현재 초안의 버전이 같으면 기본 목록에서 제외합니다.
-- 초안을 다시 수정하면 검토 대기로 복귀하며, 공개 반영 필터로 완료 항목을 조회할 수 있습니다.
-- 조회 함수만 교체하며 기존 데이터는 수정하지 않습니다. 재실행 가능.
create or replace function public.catalog_review_list(p_query text default '',p_kind text default '',p_status text default 'pending',p_page integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not public.can_review_catalog() then raise exception '검토 권한이 없습니다' using errcode='42501'; end if;
 if p_query is null or length(p_query)>100 or p_kind is null or p_kind not in ('','different','unverified')
  or p_status is null or p_status not in ('','pending','draft','ready','published','deleted') or p_page is null or p_page<0 or p_page>10000 then raise exception '조회 조건 오류'; end if;
 with filtered as (select * from catalog_review_private.items
  where (p_query='' or strpos(lower(draft->>'name'),lower(p_query))>0 or source_id=p_query)
  and (p_kind='' or review_kind=p_kind) and (case when p_status='deleted' then deleted_at is not null else deleted_at is null and (p_status='' or (p_status='pending' and (published_item_id is not null and published_revision=revision) is not true) or (p_status='published' and published_item_id is not null and published_revision=revision) or (p_status in ('draft','ready') and status=p_status and (published_item_id is not null and published_revision=revision) is not true)) end)),
 paged as (select source_id,category,review_kind,status,revision,updated_at,deleted_at,published_item_id,published_revision,draft->>'name' name,image_url
  from filtered order by source_id::bigint limit 24 offset p_page*24)
 select jsonb_build_object('total',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(to_jsonb(p) order by source_id::bigint) from paged p),'[]'),
 'counts',jsonb_build_object('all',(select count(*) from catalog_review_private.items where deleted_at is null),'deleted',(select count(*) from catalog_review_private.items where deleted_at is not null),'ready',(select count(*) from catalog_review_private.items where status='ready' and deleted_at is null and (published_item_id is not null and published_revision=revision) is not true),'published',(select count(*) from catalog_review_private.items where published_item_id is not null and published_revision=revision and deleted_at is null),'pending',(select count(*) from catalog_review_private.items where deleted_at is null and (published_item_id is not null and published_revision=revision) is not true))) into result;
 return result;
end $$;


revoke all on function public.catalog_review_list(text,text,text,integer) from public,anon;
grant execute on function public.catalog_review_list(text,text,text,integer) to authenticated;
