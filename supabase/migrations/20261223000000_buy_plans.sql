-- Stockfolio: "Buy in parts" plans, with one reminder for each part that comes due.
-- Started on the chart page after the first part is bought. The alert job (/api/cron/alerts) sends
-- the email when the day comes or the price falls far enough; the member then marks the part as bought.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again.

create table if not exists public.buy_plans (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  symbol             text not null check (symbol ~ '^[A-Z][A-Z0-9.-]{0,15}$'),
  -- Everything they plan to invest in this stock, over all three parts. Optional.
  amount             numeric check (amount > 0 and amount < 1000000000000),
  parts_done         smallint not null check (parts_done between 1 and 2),
  -- The next part is due on this day, or as soon as the price falls to dip_price.
  next_on            date not null,
  dip_price          numeric not null check (dip_price > 0 and dip_price < 10000000),
  -- When the last part was bought, and when the email about the next one went out. Set by the database and the job.
  set_at             timestamptz not null default now(),
  sent_at            timestamptz,
  unsubscribe_token  uuid not null default gen_random_uuid(),
  unique (user_id, symbol)
);
create unique index if not exists buy_plans_unsubscribe_token on public.buy_plans (unsubscribe_token);

alter table public.buy_plans enable row level security;

-- Members see and manage only their own.
drop policy if exists "Users manage their own buy plans" on public.buy_plans;
create policy "Users manage their own buy plans"
  on public.buy_plans for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Members set the plan itself; the other columns stay server-side.
revoke all on public.buy_plans from anon, authenticated;
grant select, delete on public.buy_plans to authenticated;
grant insert (symbol, amount, parts_done, next_on, dip_price), update (symbol, amount, parts_done, next_on, dip_price) on public.buy_plans to authenticated;
grant select, update, delete on public.buy_plans to service_role;

-- Each new step starts a fresh reminder, and each member can have 100 plans.
create or replace function public.buy_plans_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.buy_plans where user_id = new.user_id and symbol = new.symbol)
       and (select count(*) from public.buy_plans where user_id = new.user_id) >= 100 then
      raise exception 'You can keep up to 100 plans.';
    end if;
  elsif new.parts_done is distinct from old.parts_done or new.next_on is distinct from old.next_on or new.dip_price is distinct from old.dip_price then
    new.set_at := now();
    new.sent_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists buy_plans_before_write on public.buy_plans;
create trigger buy_plans_before_write
  before insert or update on public.buy_plans
  for each row execute function public.buy_plans_before_write();
