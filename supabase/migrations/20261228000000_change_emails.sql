-- Stockfolio: the morning email that comes only when something important changed in a member's stocks.
-- Off until the member turns it on, on the account or portfolio page. A job (/api/cron/changes) looks every
-- morning after a trading day and sends it only when "What changed" on the Portfolio page has something new.
-- Needs 20261227200000_member_visits.sql first. Run this in Supabase > SQL Editor (or with `supabase db push`).
-- It is safe to run again.

create table if not exists public.change_emails (
  user_id            uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  enabled            boolean not null default true,
  -- What came before this was in an earlier email, or before they turned it on. Set by the database and the job.
  told_until         timestamptz not null default now(),
  sent_at            timestamptz,
  unsubscribe_token  uuid not null default gen_random_uuid()
);
create unique index if not exists change_emails_unsubscribe_token on public.change_emails (unsubscribe_token);

alter table public.change_emails enable row level security;
drop policy if exists "Members manage their own change email" on public.change_emails;
create policy "Members manage their own change email" on public.change_emails for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Members only turn it on or off; the other columns stay server-side.
revoke all on public.change_emails from anon, authenticated;
grant select on public.change_emails to authenticated;
grant insert (enabled), update (enabled) on public.change_emails to authenticated;
grant select, update on public.change_emails to service_role;
grant select on public.member_visits to service_role;

-- Turned on again: start from now, not from when it was turned off.
create or replace function public.change_emails_before_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.enabled and not old.enabled then new.told_until := now(); end if;
  return new;
end;
$$;
drop trigger if exists change_emails_before_update on public.change_emails;
create trigger change_emails_before_update before update on public.change_emails
  for each row execute function public.change_emails_before_update();
