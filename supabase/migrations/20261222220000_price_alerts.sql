-- Stockfolio: one email when a stock falls to a price the member picked.
-- Set from "Help me decide" on the chart page. The alert job (/api/cron/alerts) sends the
-- email once; after that the alert rests until the member picks a price again.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again.

create table if not exists public.price_alerts (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  symbol             text not null check (symbol ~ '^[A-Z][A-Z0-9.-]{0,15}$'),
  price              numeric not null check (price > 0 and price < 10000000),
  -- When this price was picked, and when the email about it went out. Set by the database and the job.
  set_at             timestamptz not null default now(),
  sent_at            timestamptz,
  unsubscribe_token  uuid not null default gen_random_uuid(),
  unique (user_id, symbol)
);
create unique index if not exists price_alerts_unsubscribe_token on public.price_alerts (unsubscribe_token);

alter table public.price_alerts enable row level security;

-- Members see and manage only their own.
drop policy if exists "Users manage their own price alerts" on public.price_alerts;
create policy "Users manage their own price alerts"
  on public.price_alerts for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Members choose the stock and the price; the other columns stay server-side.
revoke all on public.price_alerts from anon, authenticated;
grant select, delete on public.price_alerts to authenticated;
grant insert (symbol, price), update (symbol, price) on public.price_alerts to authenticated;
grant select, update, delete on public.price_alerts to service_role;

-- A new price starts fresh, and each member can have 100. Saving a price for a stock that
-- already has one (an upsert) is always allowed.
create or replace function public.price_alerts_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.price_alerts where user_id = new.user_id and symbol = new.symbol)
       and (select count(*) from public.price_alerts where user_id = new.user_id) >= 100 then
      raise exception 'You can keep up to 100 price alerts.';
    end if;
  elsif new.price is distinct from old.price or (old.sent_at is not null and new.sent_at is not distinct from old.sent_at) then
    -- a changed price, or the same price picked again after its email went out
    new.set_at := now();
    new.sent_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists price_alerts_before_write on public.price_alerts;
create trigger price_alerts_before_write
  before insert or update on public.price_alerts
  for each row execute function public.price_alerts_before_write();
