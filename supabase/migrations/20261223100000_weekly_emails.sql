-- Stockfolio: the weekly email about the stocks a member owns.
-- Off until the member turns it on, on the account or portfolio page. A job (/api/cron/weekly) sends
-- it on Saturday, and tries again on Sunday for anyone it could not reach.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again.

create table if not exists public.weekly_emails (
  user_id            uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  enabled            boolean not null default true,
  -- The last day of the week the newest email was about, so that no week is sent twice. Set by the job.
  last_week          date,
  sent_at            timestamptz,
  unsubscribe_token  uuid not null default gen_random_uuid()
);
create unique index if not exists weekly_emails_unsubscribe_token on public.weekly_emails (unsubscribe_token);

alter table public.weekly_emails enable row level security;

-- Members see and change only their own.
drop policy if exists "Users manage their own weekly email" on public.weekly_emails;
create policy "Users manage their own weekly email"
  on public.weekly_emails for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Members only turn it on or off; the other columns stay server-side.
revoke all on public.weekly_emails from anon, authenticated;
grant select on public.weekly_emails to authenticated;
grant insert (enabled), update (enabled) on public.weekly_emails to authenticated;
grant select, update on public.weekly_emails to service_role;
