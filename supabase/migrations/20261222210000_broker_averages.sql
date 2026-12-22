-- Stockfolio: the average cost Robinhood shows, typed in by the member for stocks they sold part of.
-- Robinhood lets people pick which shares to sell, and its report does not say which they were, so the
-- average of the shares left can only be estimated from the trades until the member enters the real one.
-- Needs 20261222120000_broker_transactions.sql first.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again.

-- True when the price paid is an estimate for the reason above.
alter table public.broker_holdings add column if not exists estimated boolean not null default false;

create table if not exists public.broker_averages (
  user_id     uuid not null,
  method      text not null default 'csv',
  account_id  text not null,
  symbol      text not null check (symbol ~ '^[A-Z][A-Z0-9.-]{0,15}$'),
  -- The average holds for this many shares on this day. Later trades are counted on top of it.
  as_of       date not null,
  shares      numeric not null check (shares > 0 and shares < 1000000000),
  paid        numeric not null check (paid > 0 and paid < 10000000),
  primary key (user_id, method, account_id, symbol),
  foreign key (user_id, method) references public.broker_connections (user_id, method) on delete cascade
);
alter table public.broker_averages enable row level security;
drop policy if exists "Users read their own averages" on public.broker_averages;
create policy "Users read their own averages" on public.broker_averages for select
  to authenticated using ((select auth.uid()) = user_id);
revoke all on public.broker_averages from anon, authenticated;
grant select on public.broker_averages to authenticated;
grant select, insert, update, delete on public.broker_averages to service_role;

create or replace view public.imported_positions with (security_invoker = true) as
select h.user_id, h.symbol,
       sum(h.shares) as shares,
       case when bool_and(h.paid is not null) then sum(h.shares * h.paid) / sum(h.shares) end as paid,
       bool_or(h.estimated) and bool_and(h.paid is not null) as estimated
from public.broker_holdings h
join public.broker_connections c on c.user_id = h.user_id and c.method = h.method
where c.active
group by h.user_id, h.symbol;
revoke all on public.imported_positions from anon, authenticated;
grant select on public.imported_positions to authenticated, service_role;

-- Marks what was uploaded before this migration. The next upload or saved average works it out precisely.
update public.broker_holdings h set estimated = true
where h.method = 'csv' and not h.estimated
  and exists (select 1 from public.broker_transactions t
              where t.user_id = h.user_id and t.method = h.method and t.account_id = h.account_id and t.symbol = h.symbol and t.kind = 'sell')
  and not exists (select 1 from public.broker_averages a
                  where a.user_id = h.user_id and a.method = h.method and a.account_id = h.account_id and a.symbol = h.symbol);
