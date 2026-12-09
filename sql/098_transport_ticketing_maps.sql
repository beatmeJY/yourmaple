-- 076·맵 자료 등록 후 전체 실행. 096/097과 독립(해당 두 마을의 기존 포탈은 바뀌지 않음).
-- 오르비스 매표소·엘리니아 승강장3맵과 실제 입구/귀환 포탈 복구. 재실행 가능.
-- 에델슈타인행은 메이플랜드 연결 확인값(엘리니아 귀환), 구버전 리스항구 귀환을 사용하지 않음.
do $map098$
declare
 payload jsonb := $maps${"maps":[{"id":200000100,"name":"오르비스 매표소","street":"오르비스","render":{"v":"gms/92","ox":-1750,"oy":-404,"w":4615,"h":737},"minimap":{"v":"gms/92","cx":1798,"cy":554,"w":4678,"h":935},"portals":[{"n":"west00","to":200000000,"tp":"top00","t":2,"v":true,"h":false,"x":-1557,"y":82}],"spawns":[]},{"id":104020130,"name":"에델슈타인행 승강장","street":"엘리니아","render":{"v":"gms/100","ox":-412,"oy":-361,"w":1593,"h":721},"minimap":{"v":"gms/100","cx":460,"cy":511,"w":1689,"h":919},"portals":[{"n":"out00","to":101000000,"tp":"portal3","t":2,"v":true,"h":false,"x":-174,"y":91}],"spawns":[]},{"id":101000400,"name":"하늘나루<에레브행>","street":"엘리니아","render":{"v":"gms/92","ox":-412,"oy":-298,"w":917,"h":658},"minimap":null,"portals":[{"n":"out00","to":101000000,"tp":"in04","t":2,"v":true,"h":false,"x":-242,"y":96}],"spawns":[]}],"cities":[{"id":200000000,"before_portals":[{"n":"portal1","t":2,"v":true,"x":-1509,"y":142,"to":200000200,"tp":"portal3"},{"n":"portal2","t":2,"v":true,"x":-625,"y":-62,"to":200000001,"tp":"portal1"},{"n":"portal3","t":2,"v":true,"x":1631,"y":-38,"to":200000002,"tp":"out00"},{"n":"portal4","t":2,"v":true,"x":-763,"y":-1182,"to":200000300,"tp":"portal1"},{"n":"portal5","t":2,"v":true,"x":3281,"y":-398,"to":200010000,"tp":"top00"},{"n":"portal6","t":2,"v":true,"x":3393,"y":60,"to":200080100,"tp":"portal1"}],"portals":[{"n":"portal1","t":2,"v":true,"x":-1509,"y":142,"to":200000200,"tp":"portal3"},{"n":"portal2","t":2,"v":true,"x":-625,"y":-62,"to":200000001,"tp":"portal1"},{"n":"portal3","t":2,"v":true,"x":1631,"y":-38,"to":200000002,"tp":"out00"},{"n":"portal4","t":2,"v":true,"x":-763,"y":-1182,"to":200000300,"tp":"portal1"},{"n":"portal5","t":2,"v":true,"x":3281,"y":-398,"to":200010000,"tp":"top00"},{"n":"portal6","t":2,"v":true,"x":3393,"y":60,"to":200080100,"tp":"portal1"},{"n":"top00","to":200000100,"tp":"west00","t":2,"v":true,"h":false,"x":3452,"y":-1179}]},{"id":101000000,"before_portals":[{"h":false,"n":"gm00","t":1,"v":true,"x":44,"y":-1924,"to":101000002,"tp":"portal1"},{"n":"portal1","t":2,"v":true,"x":819,"y":-3072,"to":101000300,"tp":"out00"},{"n":"portal2","t":2,"v":true,"x":-1091,"y":-2809,"to":101010000,"tp":"portal1"},{"n":"portal4","t":2,"v":true,"x":786,"y":-2281,"to":101000001,"tp":"portal1"},{"n":"portal5","t":2,"u":"unverified","v":true,"x":324,"y":-3984,"to":101000003,"tp":"jobout00"},{"n":"portal6","t":2,"v":true,"x":-1012,"y":298,"to":100050000,"tp":"portal1"},{"h":false,"n":"in02","t":2,"v":true,"x":1330,"y":236,"to":101000200,"tp":"portal1"},{"h":false,"n":"in01","t":2,"v":true,"x":-123,"y":-1940,"to":101000002,"tp":"portal1"}],"portals":[{"h":false,"n":"gm00","t":1,"v":true,"x":44,"y":-1924,"to":101000002,"tp":"portal1"},{"n":"portal1","t":2,"v":true,"x":819,"y":-3072,"to":101000300,"tp":"out00"},{"n":"portal2","t":2,"v":true,"x":-1091,"y":-2809,"to":101010000,"tp":"portal1"},{"n":"portal4","t":2,"v":true,"x":786,"y":-2281,"to":101000001,"tp":"portal1"},{"n":"portal5","t":2,"u":"unverified","v":true,"x":324,"y":-3984,"to":101000003,"tp":"jobout00"},{"n":"portal6","t":2,"v":true,"x":-1012,"y":298,"to":100050000,"tp":"portal1"},{"h":false,"n":"in02","t":2,"v":true,"x":1330,"y":236,"to":101000200,"tp":"portal1"},{"h":false,"n":"in01","t":2,"v":true,"x":-123,"y":-1940,"to":101000002,"tp":"portal1"},{"n":"portal3","to":104020130,"tp":"out00","t":2,"v":true,"h":false,"x":1373,"y":330},{"n":"in04","to":101000400,"tp":"out00","t":7,"v":true,"h":false,"x":-702,"y":-3123}]}]}$maps$::jsonb;
 f jsonb; m public.catalog_maps; added_row public.catalog_maps; old_plain jsonb; before_plain jsonb; after_plain jsonb; new_ports jsonb; changed integer:=0;
begin
 perform pg_advisory_xact_lock(20261028,43);
 for f in select value from jsonb_array_elements(payload->'maps') loop
  select * into m from public.catalog_maps where source_id=(f->>'id')::int for update;
  if not found then
   insert into public.catalog_maps(source_id,name,street_name,name_source,render,minimap,portals,spawns)
   values((f->>'id')::int,f->>'name',f->>'street','operator',f->'render',nullif(f->'minimap','null'::jsonb),f->'portals',f->'spawns') returning * into added_row;
   insert into public.catalog_changes(entity_type,entity_id,entity_name,operation,changes,release_label)
   values('map',added_row.id,added_row.name,'INSERT',jsonb_build_object('map',jsonb_build_object('old',null,'new',f)),'매표소·승강장 등록');
   changed:=changed+1;
  elsif m.render is distinct from f->'render' or m.minimap is distinct from nullif(f->'minimap','null'::jsonb) or m.portals is distinct from f->'portals' then
   raise exception '승강장 %의 기존 자료가 예상과 다릅니다. 운영 수정을 검토하세요.',f->>'id';
  end if;
 end loop;
 for f in select value from jsonb_array_elements(payload->'cities') loop
  select * into m from public.catalog_maps where source_id=(f->>'id')::int for update;
  if not found then raise exception '연결할 마을 %가 없습니다.',f->>'id'; end if;
  select coalesce(jsonb_agg(p-'h' order by ord),'[]'::jsonb) into old_plain from jsonb_array_elements(m.portals) with ordinality e(p,ord);
  select jsonb_agg(p-'h' order by ord) into before_plain from jsonb_array_elements(f->'before_portals') with ordinality e(p,ord);
  select jsonb_agg(p-'h' order by ord) into after_plain from jsonb_array_elements(f->'portals') with ordinality e(p,ord);
  if old_plain not in (before_plain,after_plain) then raise exception '마을 % 포탈이 예상과 다릅니다.',f->>'id'; end if;
  select jsonb_agg(case when old.saved ? 'h' then p||jsonb_build_object('h',old.saved->'h') else p end order by ord) into new_ports
  from jsonb_array_elements(f->'portals') with ordinality e(p,ord)
  left join lateral(select q as saved from jsonb_array_elements(m.portals) q where q->>'n'=p->>'n') old on true;
  if m.portals is distinct from new_ports then
   update public.catalog_maps set portals=new_ports where id=m.id;
   insert into public.catalog_changes(entity_type,entity_id,entity_name,operation,changes,release_label)
   values('map',m.id,m.name,'UPDATE',jsonb_build_object('portals',jsonb_build_object('old',m.portals,'new',new_ports)),'매표소·승강장 연결 복구');
   changed:=changed+1;
  end if;
 end loop;
 if changed>0 then update public.catalog_revision set revision=revision+1,updated_at=now() where singleton; end if;
end;
$map098$;
select source_id,name,portals from public.catalog_maps where source_id in (200000100,104020130,101000400) order by source_id;
