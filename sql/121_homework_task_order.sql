  -- 숙제 체크리스트 숙제표 순서(사용자마다) — 2026-12-18 사용자 요청: 숙제표를 끌어다 놓아 순서를 바꾸고 계정에 저장.
  -- sql/031_homework_members.sql(homework_prefs) 다음에 실행한다. 다시 실행해도 안전하다.
  -- 본인 행만 읽고 쓰는 RLS 는 031 의 정책을 그대로 쓴다.
  
  alter table public.homework_prefs
    add column if not exists task_order text[] not null default '{}';
  
  alter table public.homework_prefs drop constraint if exists homework_prefs_task_order_size;
  alter table public.homework_prefs
    add constraint homework_prefs_task_order_size check (cardinality(task_order) <= 300);
  
  comment on column public.homework_prefs.task_order is '숙제표 순서(숙제 key). 없는 숙제는 기본 순서 자리에 끼워 보인다';
  
  notify pgrst, 'reload schema';
