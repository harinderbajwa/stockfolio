-- Stockfolio: connect Schwab directly, and stop using SnapTrade.
-- Schwab adds to what comes from Robinhood instead of replacing it. Of the Robinhood ways (helper and
-- csv) still only one counts at a time, because they describe the same account.
-- Anyone still connected through SnapTrade should press Disconnect on the account page BEFORE this
-- runs and the new version is live, because that is what ends SnapTrade's access to their account.
-- Removes what came from SnapTrade (typed, uploaded and helper holdings stay) and the keys to it.
-- Needs 20261222210000_broker_averages.sql first.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again.

delete from public.broker_connections where method = 'snaptrade'; -- takes its holdings and keys along

-- Whoever went by SnapTrade now goes by the way they have left, the most recently updated one first.
update public.broker_connections c set active = true
where c.status <> 'waiting' and c.method <> 'schwab'
  and not exists (select 1 from public.broker_connections a where a.user_id = c.user_id and a.active and a.method <> 'schwab')
  and c.method = (select b.method from public.broker_connections b
                  where b.user_id = c.user_id and b.status <> 'waiting' and b.method <> 'schwab'
                  order by b.last_sync_at desc nulls last, b.method limit 1);

alter table public.broker_connections drop constraint if exists broker_connections_method_check;
alter table public.broker_connections add constraint broker_connections_method_check check (method in ('helper', 'csv', 'schwab'));
-- When the member has to sign in at the broker again. Schwab allows 7 days.
alter table public.broker_connections add column if not exists sign_in_by timestamptz;

alter table public.broker_secrets drop column if exists snaptrade_user, drop column if exists snaptrade_secret;
-- Schwab's long-lived sign-in, encrypted with a key that only the site has (src/lib/brokers/schwab.ts).
alter table public.broker_secrets add column if not exists sign_in text;

-- One active connection for each broker, instead of one in all.
drop index if exists public.broker_connections_one_active;
create unique index broker_connections_one_active on public.broker_connections (user_id, (method = 'schwab')) where active;

create or replace view public.imported_positions with (security_invoker = true) as
select h.user_id, h.symbol,
       sum(h.shares) as shares,
       case when bool_and(h.paid is not null) then sum(h.shares * h.paid) / sum(h.shares) end as paid,
       bool_or(h.estimated) and bool_and(h.paid is not null) as estimated,
       array_agg(distinct case h.method when 'schwab' then 'Schwab' else 'Robinhood' end) as brokers
from public.broker_holdings h
join public.broker_connections c on c.user_id = h.user_id and c.method = h.method
where c.active
group by h.user_id, h.symbol;
revoke all on public.imported_positions from anon, authenticated;
grant select on public.imported_positions to authenticated, service_role;

-- As before, except that a connection becomes active when no other one for the same broker is.
create or replace function public.replace_broker_holdings(p_user uuid, p_method text, p_accounts jsonb, p_holdings jsonb)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  c public.broker_connections;
  merged jsonb;
begin
  select * into c from public.broker_connections where user_id = p_user and method = p_method for update;
  if not found then return false; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', a ->> 'id', 'name', a ->> 'name',
      'on', coalesce((select (o ->> 'on')::boolean from jsonb_array_elements(c.accounts) o where o ->> 'id' = a ->> 'id' limit 1), true)
    ) order by n), '[]'::jsonb)
  into merged from jsonb_array_elements(p_accounts) with ordinality as t(a, n);

  delete from public.broker_holdings where user_id = p_user and method = p_method;
  insert into public.broker_holdings (user_id, method, account_id, symbol, shares, paid)
  select p_user, p_method, h.account, h.symbol, sum(h.shares),
         case when c.import_paid and bool_and(h.paid is not null) then sum(h.shares * h.paid) / sum(h.shares) end
  from jsonb_to_recordset(p_holdings) as h(account text, symbol text, shares numeric, paid numeric)
  where exists (select 1 from jsonb_array_elements(merged) m where m ->> 'id' = h.account and (m ->> 'on')::boolean)
  group by h.account, h.symbol;

  update public.broker_connections set
    accounts = merged, status = 'connected', last_error = null, last_sync_at = now(), sync_requested_at = null,
    active = active or not exists (select 1 from public.broker_connections o
                                   where o.user_id = p_user and o.active and (o.method = 'schwab') = (p_method = 'schwab'))
  where user_id = p_user and method = p_method;
  return true;
end;
$$;

-- Makes one connection the one Stockfolio uses for its broker.
create or replace function public.use_broker_connection(p_user uuid, p_method text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.broker_connections where user_id = p_user and method = p_method and status <> 'waiting') then return; end if;
  update public.broker_connections set active = false
    where user_id = p_user and active and (method = 'schwab') = (p_method = 'schwab');
  update public.broker_connections set active = true where user_id = p_user and method = p_method;
end;
$$;
