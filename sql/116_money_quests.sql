-- 돈 되는 퀘스트 목록(2026-12-12 사용자 요청): 내가 고른 퀘스트마다 1회 수익(메소)·걸리는 시간(분)을 직접 적어 두고,
-- 아직 안 깬 내 캐릭터 수 × 1회 수익으로 "남은 수익"을 본다. 깬 여부는 090의 character_catalog_quests 를 그대로 쓴다.
-- 퀘스트 번호(quest_source_id)로 잇는 이유는 090과 같다(공용 퀘스트를 다시 등록해도 번호가 그대로).
-- 개인 데이터라 user_id + assign_user_id 트리거 + RLS(본인 행만). 090 이후 실행. 같은 파일을 다시 실행해도 안전합니다(적어 둔 값은 그대로).
begin;

create table if not exists public.money_quests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  quest_source_id integer not null,
  profit bigint,
  minutes numeric(6, 1),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.money_quests is '내가 고른 돈 되는 퀘스트(1회 수익·걸리는 시간은 사용자가 적음, 비우면 화면에서 숨김)';

alter table public.money_quests drop constraint if exists money_quests_values_check;
alter table public.money_quests add constraint money_quests_values_check check (
  quest_source_id > 0
  and (profit is null or profit between 0 and 999999999999)
  and (minutes is null or minutes > 0 and minutes <= 1440)
);
create unique index if not exists money_quests_user_quest_idx on public.money_quests (user_id, quest_source_id);

drop trigger if exists money_quests_assign_user_id on public.money_quests;
create trigger money_quests_assign_user_id
  before insert or update on public.money_quests
  for each row execute function public.assign_user_id();

alter table public.money_quests enable row level security;
revoke all on table public.money_quests from anon, authenticated;
grant select, insert, update, delete on table public.money_quests to authenticated;
grant all on table public.money_quests to service_role;

drop policy if exists money_quests_select_own on public.money_quests;
create policy money_quests_select_own on public.money_quests for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists money_quests_insert_own on public.money_quests;
create policy money_quests_insert_own on public.money_quests for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists money_quests_update_own on public.money_quests;
create policy money_quests_update_own on public.money_quests for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists money_quests_delete_own on public.money_quests;
create policy money_quests_delete_own on public.money_quests for delete to authenticated
  using ((select auth.uid()) = user_id);

commit;
