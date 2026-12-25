-- Stockfolio: run the alert job every minute on weekdays, from Supabase, so that emails go
-- out when a price is hit or a signal appears.
--
-- Vercel's free (Hobby) plan only allows a once-a-day cron, which vercel.json uses for one
-- check after the close. Without this file, that is the only time emails go out. Supabase
-- can call the job every minute instead, using pg_cron and pg_net (both free and built in).
--
-- NOT a migration: it holds your site address and secret. Before running it in
-- Supabase > SQL Editor, replace the two values below:
--   the address after url :=  your site address, the same as NEXT_PUBLIC_SITE_URL
--   YOUR-CRON-SECRET         the same value as CRON_SECRET in Vercel
-- Fill in the secret only in the SQL Editor. Never save it in this file: the repository is public.
-- Run it again any time to change them. To stop: select cron.unschedule('stockfolio-alerts');

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Keep the secret in Supabase Vault rather than in the job text.
select vault.create_secret('YOUR-CRON-SECRET', 'stockfolio_cron_secret')
where not exists (select 1 from vault.secrets where name = 'stockfolio_cron_secret');
select vault.update_secret(id, 'YOUR-CRON-SECRET') from vault.secrets where name = 'stockfolio_cron_secret';

-- Every minute, 13:00 to 01:00 UTC on weekdays (covers 9:30 to 20:00 New York time in winter
-- and summer). The app itself skips work outside market hours, and reads a signal again only
-- when a new candle may have closed.
select cron.schedule(
  'stockfolio-alerts',
  '* 13-23,0 * * 1-5',
  $$
  select net.http_post(
    url := 'https://stockfolios.vercel.app/api/cron/alerts',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'stockfolio_cron_secret'),
      'Content-Type', 'application/json'
    ),
    timeout_milliseconds := 60000
  );
  $$
);

-- Lets the site tell members how soon an email arrives. It says only yes or no.
create or replace function public.alerts_every_minute()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from cron.job where jobname = 'stockfolio-alerts' and active and schedule like '* %') $$;
revoke all on function public.alerts_every_minute() from public, anon;
grant execute on function public.alerts_every_minute() to authenticated;

-- Shows the owner, on the Admin page, what the site answered to the last call. Only the site's secret key can ask.
create or replace function public.alerts_last_answer()
returns table (status integer, at timestamptz, error text)
language sql
stable
security definer
set search_path = ''
as $$ select status_code, created, error_msg from net._http_response order by id desc limit 1 $$;
revoke all on function public.alerts_last_answer() from public, anon, authenticated;
grant execute on function public.alerts_last_answer() to service_role;
notify pgrst, 'reload schema';
