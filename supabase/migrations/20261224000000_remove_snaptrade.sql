-- Stockfolio: SnapTrade is no longer used. Members bring in Robinhood with the helper, which signs
-- in to Robinhood directly, or by uploading a report.
-- Anyone still connected through SnapTrade should press Disconnect on the account page BEFORE this
-- runs and the new version is live, because that is what ends SnapTrade's access to their account.
-- Removes what came from SnapTrade (typed, uploaded and helper holdings stay) and the keys to it.
-- Needs 20261222120000_broker_transactions.sql first.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again.

delete from public.broker_connections where method = 'snaptrade'; -- takes its holdings and keys along

-- Whoever went by SnapTrade now goes by the way they have left, the most recently updated one first.
update public.broker_connections c set active = true
where c.status <> 'waiting'
  and not exists (select 1 from public.broker_connections a where a.user_id = c.user_id and a.active)
  and c.method = (select b.method from public.broker_connections b where b.user_id = c.user_id and b.status <> 'waiting'
                  order by b.last_sync_at desc nulls last, b.method limit 1);

alter table public.broker_connections drop constraint if exists broker_connections_method_check;
alter table public.broker_connections add constraint broker_connections_method_check check (method in ('helper', 'csv'));
alter table public.broker_secrets drop column if exists snaptrade_user, drop column if exists snaptrade_secret;
