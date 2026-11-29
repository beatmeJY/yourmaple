-- 물약 거래소 가격 기록(2026-11-29).
-- 물약 효율 화면(/potions/)에서 물약마다 거래소 가격을 적으면 한 줄씩 쌓이고, 가장 최근 값으로 계산합니다.
--   item_id = 게임 아이템 번호(예: 파워 엘릭서 2000005). 물약 목록은 화면 코드(js/potion-data.js)에 있어 도감 표와 잇지 않습니다.
-- 본인 기록만 읽고 쓰고 지웁니다. 같은 파일을 다시 실행해도 안전합니다.

create table if not exists public.potion_market_prices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  item_id integer not null,
  price bigint not null,
  created_at timestamptz not null default now()
);

comment on table public.potion_market_prices is '물약 거래소 가격 기록. 바꿀 때마다 한 줄씩 쌓입니다';
comment on column public.potion_market_prices.item_id is '게임 아이템 번호(js/potion-data.js 의 id)';
comment on column public.potion_market_prices.price is '기록한 시점의 거래소 가격(개당 메소)';

alter table public.potion_market_prices drop constraint if exists potion_market_prices_item_check;
alter table public.potion_market_prices
  add constraint potion_market_prices_item_check
  check (item_id between 2000000 and 2999999);

alter table public.potion_market_prices drop constraint if exists potion_market_prices_price_check;
alter table public.potion_market_prices
  add constraint potion_market_prices_price_check
  check (price between 1 and 10000000000);

create index if not exists potion_market_prices_user_idx
  on public.potion_market_prices (user_id, item_id, created_at desc);

drop trigger if exists potion_market_prices_assign_user_id on public.potion_market_prices;
create trigger potion_market_prices_assign_user_id
  before insert or update on public.potion_market_prices
  for each row execute function public.assign_user_id();

alter table public.potion_market_prices enable row level security;
revoke all on table public.potion_market_prices from anon, authenticated;
grant select, insert, update, delete on table public.potion_market_prices to authenticated;
grant all on table public.potion_market_prices to service_role;

drop policy if exists potion_market_prices_select_own on public.potion_market_prices;
create policy potion_market_prices_select_own
on public.potion_market_prices for select to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists potion_market_prices_insert_own on public.potion_market_prices;
create policy potion_market_prices_insert_own
on public.potion_market_prices for insert to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists potion_market_prices_update_own on public.potion_market_prices;
create policy potion_market_prices_update_own
on public.potion_market_prices for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists potion_market_prices_delete_own on public.potion_market_prices;
create policy potion_market_prices_delete_own
on public.potion_market_prices for delete to authenticated
using ((select auth.uid()) = user_id);
