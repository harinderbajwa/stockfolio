-- Stockfolio: run the alert job every 5 minutes on weekdays, from Supabase.
--
-- Vercel's free (Hobby) plan only allows a once-a-day cron, which vercel.json uses for the
-- after-close check (long and medium term roles). Day and short term alerts need the job
-- to run during the trading day, so Supabase calls it instead, using pg_cron and pg_net
-- (both free and built in).
--
-- NOT a migration: it holds your site address and secret. Before running it in
-- Supabase > SQL Editor, replace the two values below:
--   https://YOUR-SITE        your site address, the same as NEXT_PUBLIC_SITE_URL
--   YOUR-CRON-SECRET         the same value as CRON_SECRET in Vercel
-- Run it again any time to change them. To stop: select cron.unschedule('stockfolio-alerts');

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Keep the secret in Supabase Vault rather than in the job text.
select vault.create_secret('YOUR-CRON-SECRET', 'stockfolio_cron_secret')
where not exists (select 1 from vault.secrets where name = 'stockfolio_cron_secret');
select vault.update_secret(id, 'YOUR-CRON-SECRET') from vault.secrets where name = 'stockfolio_cron_secret';

-- Every 5 minutes, 13:00 to 01:00 UTC on weekdays (covers 9:30 to 20:00 New York time in
-- winter and summer). The app itself skips work outside market hours.
select cron.schedule(
  'stockfolio-alerts',
  '*/5 13-23,0 * * 1-5',
  $$
  select net.http_post(
    url := 'https://YOUR-SITE/api/cron/alerts',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'stockfolio_cron_secret'),
      'Content-Type', 'application/json'
    ),
    timeout_milliseconds := 60000
  );
  $$
);
