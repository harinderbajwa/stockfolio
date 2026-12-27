-- Stockfolio: the free Sunday email for visitors without an account.
-- We keep an email address and nothing else about the person. It counts only after a click in a first email.
-- Stopping deletes the row, and an address that never confirmed is deleted after a week.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again.

create table if not exists public.visitor_emails (
  email         text primary key check (email = lower(email) and length(email) <= 254),
  -- The key in the links of our emails: confirm, and stop.
  token         uuid not null unique default gen_random_uuid(),
  -- The last time somebody typed this address in, and how often since it was first typed in.
  asked_at      timestamptz not null default now(),
  asked         smallint not null default 1,
  confirmed_at  timestamptz,
  -- The Sunday of the last email.
  last_week     date
);

-- Only the site's server reads or changes it, never a browser.
alter table public.visitor_emails enable row level security;
revoke all on public.visitor_emails from anon, authenticated;
grant select, insert, update, delete on public.visitor_emails to service_role;

-- Somebody typed in an address. `answer` is what to do now:
--   send   email the link to confirm, with this token
--   quiet  send nothing: already confirmed, asked within the last day, or asked twice without confirming
--   full   no room today (a_day first emails sent) or on the list (at_most confirmed)
create or replace function public.visitor_email_ask(address text, a_day int, at_most int)
returns table (answer text, token uuid)
language plpgsql security definer set search_path = '' as $$
declare
  r public.visitor_emails;
begin
  -- One at a time, so that many at once cannot get past the limits.
  perform pg_advisory_xact_lock(hashtext('visitor_emails'));
  delete from public.visitor_emails v where v.confirmed_at is null and v.asked_at < now() - interval '7 days';
  select * into r from public.visitor_emails v where v.email = address;
  if r.confirmed_at is not null or r.asked >= 2 or r.asked_at > now() - interval '1 day' then
    return query select 'quiet'::text, null::uuid;
  elsif (select count(*) from public.visitor_emails v where v.asked_at > now() - interval '1 day') >= a_day
     or (select count(*) from public.visitor_emails v where v.confirmed_at is not null) >= at_most then
    return query select 'full'::text, null::uuid;
  else
    return query
      insert into public.visitor_emails as v (email) values (address)
      on conflict (email) do update set asked_at = now(), asked = v.asked + 1
      returning 'send'::text, v.token;
  end if;
end;
$$;
revoke all on function public.visitor_email_ask(text, int, int) from public, anon, authenticated;
grant execute on function public.visitor_email_ask(text, int, int) to service_role;
