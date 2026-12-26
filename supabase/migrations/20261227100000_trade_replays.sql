-- Stockfolio: Decision Replay for trades from an uploaded report.
-- When a member replays an older trade they see what was known that day, say whether they would decide the same
-- again, and only then see what came of it. Their answer is kept here, one for each stock, day and side. It is
-- added once and not changed, only the member can read it, and it goes when they remove the uploaded report.
-- Needs 20261222120000_broker_transactions.sql first. Run this in Supabase > SQL Editor (or with `supabase db push`).
-- It is safe to run again.

create table if not exists public.trade_replays (
  user_id    uuid not null default auth.uid(),
  -- Goes together with the uploaded trades.
  method     text not null default 'csv' check (method = 'csv'),
  symbol     text not null check (symbol ~ '^[A-Z][A-Z0-9.-]{0,15}$'),
  traded_on  date not null,
  kind       text not null check (kind in ('buy', 'sell')),
  again      text not null check (again in ('Yes', 'No', 'Not sure')),
  said_at    timestamptz not null default now(),
  primary key (user_id, symbol, traded_on, kind),
  foreign key (user_id, method) references public.broker_connections (user_id, method) on delete cascade
);
alter table public.trade_replays enable row level security;
drop policy if exists "Members read their own replays" on public.trade_replays;
create policy "Members read their own replays" on public.trade_replays for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "Members add their own replays" on public.trade_replays;
create policy "Members add their own replays" on public.trade_replays for insert to authenticated
  with check ((select auth.uid()) = user_id and exists (
    select 1 from public.broker_transactions t
    where t.user_id = (select auth.uid()) and t.method = 'csv' and t.symbol = trade_replays.symbol and t.traded_on = trade_replays.traded_on and t.kind = trade_replays.kind));
revoke all on public.trade_replays from anon, authenticated;
grant select on public.trade_replays to authenticated;
grant insert (symbol, traded_on, kind, again) on public.trade_replays to authenticated;
