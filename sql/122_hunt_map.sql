  -- 사냥 기록에 고른 맵(2026-12-18 사용자 요청: 사냥 기록에서 맵을 먼저 고르기).
  -- 도감 맵의 게임 맵 번호(catalog_maps.source_id)를 저장한다. 도감을 다시 등록해도 끊기지 않게 내부 id 대신 번호를 쓰고,
  -- 외래키는 걸지 않는다(맵이 도감에서 빠져도 기록은 남고, 화면은 이름(title)으로 보여 준다).
  -- 사냥터 이름은 예전처럼 title 칸에 함께 저장한다. 예전 기록은 바꾸지 않는다. 같은 파일을 다시 실행해도 안전하다.
  
  alter table public.hunts add column if not exists map_id integer;
  
  alter table public.hunts drop constraint if exists hunts_map_id_check;
  alter table public.hunts add constraint hunts_map_id_check check (map_id is null or map_id between 0 and 999999999);
  
  comment on column public.hunts.map_id is '사냥한 맵 번호(catalog_maps.source_id). 비어 있으면 이름만 적은 기록';
  
  notify pgrst, 'reload schema';
