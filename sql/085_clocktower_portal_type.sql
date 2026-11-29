-- 084 적용 후 시계탑 깊은 곳 왼쪽 포탈의 종류만 교정합니다. 전체 실행/재실행 가능.
do $map085$
declare before_rows jsonb; changed_count integer;
begin
 perform pg_advisory_xact_lock(20261028,43);
 perform 1 from public.catalog_maps where source_id=220080000 for update;
 select coalesce(jsonb_agg(to_jsonb(m)),'[]'::jsonb) into before_rows
 from public.catalog_maps m where source_id=220080000;
 update public.catalog_maps m set portals=(
  select jsonb_agg(case when p->>'n'='st00' and p->>'to'='220060400' and p->>'t'='1' and p->>'v'='true'
   then p||jsonb_build_object('t',2,'v',true) else p end order by ord)
  from jsonb_array_elements(m.portals) with ordinality as e(p,ord)
 ) where m.source_id=220080000 and exists(select 1 from jsonb_array_elements(m.portals) p
   where p->>'n'='st00' and p->>'to'='220060400' and p->>'t'='1' and p->>'v'='true');
 insert into public.catalog_changes(entity_type,entity_id,entity_name,operation,changes,release_label)
 select 'map',m.id,m.name,'UPDATE',jsonb_build_object('portals',jsonb_build_object('old',b->'portals','new',m.portals)), '포탈 종류 교정'
 from public.catalog_maps m join jsonb_array_elements(before_rows) b on m.id=(b->>'id')::uuid
 where b->'portals' is distinct from m.portals;
 get diagnostics changed_count = row_count;
 if changed_count > 0 then
  update public.catalog_revision set revision=revision+1,updated_at=now() where singleton;
 end if;
end;
$map085$;
select source_id,portals from public.catalog_maps where source_id=220080000;
