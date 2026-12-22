-- Stockfolio: holdings brought in from a member's Robinhood account.
-- Two ways to connect, both set up on the account page:
--   snaptrade  the member approves read-only access through SnapTrade
--   helper     a small program on the member's own computer sends the holdings
-- A member can have both, but only the active one is used, so nothing is counted twice.
-- Imported holdings are kept apart from the answers typed on the chart page
-- (public.holdings), which come back when the member disconnects.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again.

create table if not exists public.broker_connections (
  user_id            uuid not null references auth.users (id) on delete cascade,
  method             text not null check (method in ('snaptrade', 'helper')),
  -- waiting: started but nothing received yet; connected; attention: the member must do something
  status             text not null default 'waiting' check (status in ('waiting', 'connected', 'attention')),
  active             boolean not null default false,
  -- Settings the member chooses.
  every              text not null default 'daily' check (every in ('hourly', 'daily', 'manual')),
  import_paid        boolean not null default true,
  -- [{ "id": "...", "name": "Individual", "on": true }]. Never a brokerage account number.
  accounts           jsonb not null default '[]'::jsonb,
  sync_requested_at  timestamptz,
  last_sync_at       timestamptz,
  last_error         text,
  created_at         timestamptz not null default now(),
  primary key (user_id, method)
);
create unique index if not exists broker_connections_one_active on public.broker_connections (user_id) where active;

create table if not exists public.broker_holdings (
  user_id     uuid not null,
  method      text not null,
  account_id  text not null,
  symbol      text not null check (symbol ~ '^[A-Z][A-Z0-9.-]{0,15}$'),
  shares      numeric not null check (shares > 0 and shares < 1000000000),
  paid        numeric check (paid > 0 and paid < 10000000),
  primary key (user_id, method, account_id, symbol),
  foreign key (user_id, method) references public.broker_connections (user_id, method) on delete cascade
);

-- Keys that only the server may read: members have no access to this table at all.
create table if not exists public.broker_secrets (
  user_id            uuid not null,
  method             text not null,
  snaptrade_user     text,
  snaptrade_secret   text,
  -- The helper's one-time pairing code and its long-lived key, stored only as SHA-256 hashes.
  pair_hash          text unique,
  pair_expires_at    timestamptz,
  token_hash         text unique,
  primary key (user_id, method),
  foreign key (user_id, method) references public.broker_connections (user_id, method) on delete cascade
);

alter table public.broker_connections enable row level security;
alter table public.broker_holdings enable row level security;
alter table public.broker_secrets enable row level security;

-- Members can read their own connections and imported holdings. All changes go through the server.
drop policy if exists "Users read their own connections" on public.broker_connections;
create policy "Users read their own connections" on public.broker_connections for select
  to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users read their own imported holdings" on public.broker_holdings;
create policy "Users read their own imported holdings" on public.broker_holdings for select
  to authenticated using ((select auth.uid()) = user_id);

revoke all on public.broker_connections, public.broker_holdings, public.broker_secrets from anon, authenticated;
grant select on public.broker_connections, public.broker_holdings to authenticated;
grant select, insert, update, delete on public.broker_connections, public.broker_holdings, public.broker_secrets to service_role;

-- What each member owns according to their active connection, all accounts added together.
-- The price paid is the average, and empty when any account does not give one.
create or replace view public.imported_positions with (security_invoker = true) as
select h.user_id, h.symbol,
       sum(h.shares) as shares,
       case when bool_and(h.paid is not null) then sum(h.shares * h.paid) / sum(h.shares) end as paid
from public.broker_holdings h
join public.broker_connections c on c.user_id = h.user_id and c.method = h.method
where c.active
group by h.user_id, h.symbol;
revoke all on public.imported_positions from anon, authenticated;
grant select on public.imported_positions to authenticated, service_role;

-- Replaces everything imported through one connection, in one step, so a failed update never
-- leaves half a portfolio. Accounts the member switched off are left out.
-- Returns false when the connection no longer exists.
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
    active = active or not exists (select 1 from public.broker_connections where user_id = p_user and active)
  where user_id = p_user and method = p_method;
  return true;
end;
$$;

-- Saves the member's choices and at once forgets whatever they switched off.
create or replace function public.save_broker_settings(p_user uuid, p_method text, p_every text, p_import_paid boolean, p_accounts_on text[])
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.broker_connections set
    every = p_every, import_paid = p_import_paid,
    accounts = coalesce((select jsonb_agg(a || jsonb_build_object('on', (a ->> 'id') = any (p_accounts_on)) order by n)
                         from jsonb_array_elements(accounts) with ordinality as t(a, n)), '[]'::jsonb)
  where user_id = p_user and method = p_method;
  delete from public.broker_holdings where user_id = p_user and method = p_method and not (account_id = any (p_accounts_on));
  if not p_import_paid then
    update public.broker_holdings set paid = null where user_id = p_user and method = p_method;
  end if;
end;
$$;

-- Makes one connection the one Stockfolio uses.
create or replace function public.use_broker_connection(p_user uuid, p_method text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.broker_connections where user_id = p_user and method = p_method and status <> 'waiting') then return; end if;
  update public.broker_connections set active = false where user_id = p_user and active;
  update public.broker_connections set active = true where user_id = p_user and method = p_method;
end;
$$;

revoke all on function public.replace_broker_holdings(uuid, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.save_broker_settings(uuid, text, text, boolean, text[]) from public, anon, authenticated;
revoke all on function public.use_broker_connection(uuid, text) from public, anon, authenticated;
grant execute on function public.replace_broker_holdings(uuid, text, jsonb, jsonb) to service_role;
grant execute on function public.save_broker_settings(uuid, text, text, boolean, text[]) to service_role;
grant execute on function public.use_broker_connection(uuid, text) to service_role;
