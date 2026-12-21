-- Stockfolio: email alerts on trade signals.
-- A member turns on alerts for one stock and one trading role. A scheduled job
-- (/api/cron/alerts) reads the role's time frame ladder for each alert and emails the
-- member when the signal becomes "Buy signal" or "Sell signal" (time to act), and, if
-- they ask for it, when a setup starts forming.
-- Run this once in Supabase > SQL Editor (or with `supabase db push`).

create table if not exists public.alerts (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  symbol             text not null check (symbol ~ '^[A-Z][A-Z0-9.-]{0,15}$'),
  role               text not null check (role in ('day', 'short', 'medium', 'long')),
  notify_forming     boolean not null default false,
  enabled            boolean not null default true,
  -- Written by the scheduled job only (members cannot change these columns).
  last_state         text,
  last_side          smallint,
  last_checked_at    timestamptz,
  last_sent_state    text,
  last_sent_side     smallint,
  last_sent_at       timestamptz,
  unsubscribe_token  uuid not null default gen_random_uuid(),
  created_at         timestamptz not null default now()
);

create unique index if not exists alerts_user_symbol_role on public.alerts (user_id, symbol, role);
create unique index if not exists alerts_unsubscribe_token on public.alerts (unsubscribe_token);
create index if not exists alerts_enabled on public.alerts (symbol) where enabled;

alter table public.alerts enable row level security;

-- Members see and manage only their own alerts.
drop policy if exists "Users manage their own alerts" on public.alerts;
create policy "Users manage their own alerts"
  on public.alerts for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Members may only set what to watch and how; the job's bookkeeping columns stay server-side.
revoke all on public.alerts from anon, authenticated;
grant select, delete on public.alerts to authenticated;
grant insert (symbol, role, notify_forming, enabled) on public.alerts to authenticated;
grant update (notify_forming, enabled) on public.alerts to authenticated;

-- Cap each member at 100 alerts, and start a fresh alert (or a re-enabled one) without
-- a baseline, so the first check records the current state instead of emailing it.
create or replace function public.alerts_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.alerts where user_id = new.user_id) >= 100 then
      raise exception 'You can keep up to 100 alerts.';
    end if;
  elsif new.enabled and not old.enabled then
    new.last_state := null;
    new.last_side := null;
    new.last_checked_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists alerts_before_write on public.alerts;
create trigger alerts_before_write
  before insert or update on public.alerts
  for each row execute function public.alerts_before_write();
