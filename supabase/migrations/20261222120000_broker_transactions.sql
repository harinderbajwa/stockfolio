-- Stockfolio: a member's own trades, read from Robinhood's account activity report (a CSV
-- file they download and upload on the account page). Shares owned and the price paid are
-- worked out from them, and the chart shows what was bought and sold on which day.
-- Needs 20261222000000_broker_connections.sql first.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again.

alter table public.broker_connections drop constraint if exists broker_connections_method_check;
alter table public.broker_connections add constraint broker_connections_method_check
  check (method in ('snaptrade', 'helper', 'csv'));

create table if not exists public.broker_transactions (
  id          bigint generated always as identity primary key,
  user_id     uuid not null,
  method      text not null,
  account_id  text not null,
  traded_on   date not null,
  symbol      text not null check (symbol ~ '^[A-Z][A-Z0-9.-]{0,15}$'),
  -- in and out: shares that moved without a trade, such as a transfer, a gift or a merger
  -- other: something happened to the shares that we could not read
  kind        text not null check (kind in ('buy', 'sell', 'split', 'in', 'out', 'other')),
  -- The change in shares: negative for a sell, for shares going out, and for a reverse split.
  shares      numeric not null check (shares <> 0 and abs(shares) < 1000000000),
  price       numeric check (price > 0 and price < 10000000),
  foreign key (user_id, method) references public.broker_connections (user_id, method) on delete cascade
);
create index if not exists broker_transactions_lookup on public.broker_transactions (user_id, symbol, traded_on);

alter table public.broker_transactions enable row level security;
drop policy if exists "Users read their own trades" on public.broker_transactions;
create policy "Users read their own trades" on public.broker_transactions for select
  to authenticated using ((select auth.uid()) = user_id);
revoke all on public.broker_transactions from anon, authenticated;
grant select on public.broker_transactions to authenticated;
grant select, insert, update, delete on public.broker_transactions to service_role;

-- The trades to show: those in accounts the member has switched on.
create or replace view public.imported_trades with (security_invoker = true) as
select t.user_id, t.id, t.traded_on, t.symbol, t.kind, t.shares, t.price, a ->> 'name' as account
from public.broker_transactions t
join public.broker_connections c on c.user_id = t.user_id and c.method = t.method
cross join lateral jsonb_array_elements(c.accounts) a
where a ->> 'id' = t.account_id and (a ->> 'on')::boolean;
revoke all on public.imported_trades from anon, authenticated;
grant select on public.imported_trades to authenticated, service_role;

-- Saves one report. A report is complete for the days it covers, so whatever was saved for
-- those days in that account is replaced: uploading overlapping reports never counts a trade twice.
-- p_trades: [["2026-01-31", "AAPL", "buy", 10, 182.5], ...]
create or replace function public.save_broker_trades(p_user uuid, p_method text, p_account text, p_from date, p_to date, p_trades jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  insert into public.broker_connections (user_id, method, every) values (p_user, p_method, 'manual')
    on conflict (user_id, method) do nothing;
  perform 1 from public.broker_connections where user_id = p_user and method = p_method for update;
  delete from public.broker_transactions
    where user_id = p_user and method = p_method and account_id = p_account and traded_on between p_from and p_to;
  insert into public.broker_transactions (user_id, method, account_id, traded_on, symbol, kind, shares, price)
  select p_user, p_method, p_account, (t ->> 0)::date, t ->> 1, t ->> 2, (t ->> 3)::numeric, (t ->> 4)::numeric
  from jsonb_array_elements(p_trades) with ordinality as x(t, n)
  where (t ->> 0)::date between p_from and p_to
  order by n;
  if (select count(*) from public.broker_transactions where user_id = p_user) > 50000 then
    raise exception 'You can save up to 50,000 trades.';
  end if;
end;
$$;
revoke all on function public.save_broker_trades(uuid, text, text, date, date, jsonb) from public, anon, authenticated;
grant execute on function public.save_broker_trades(uuid, text, text, date, date, jsonb) to service_role;
