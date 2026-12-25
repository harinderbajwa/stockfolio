-- Stockfolio: one update at a time may use a saved broker sign-in.
-- A broker can replace the sign-in each time it is used, after which the old one no longer works. Two
-- updates at once would both use the old one, and the second would be refused. The first now holds the
-- sign-in until this time or until it has saved the new one, whichever comes first.
-- Needs 20261224000000_schwab.sql first. Schwab does not connect or update until this has been run.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again.

alter table public.broker_secrets add column if not exists busy_until timestamptz;
