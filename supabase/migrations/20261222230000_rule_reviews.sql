-- Stockfolio: the owner's reviews and notes on the signal rules (/admin/rules).
-- The rules themselves live in the code (src/lib/chart-rules). This only keeps who-checked-what:
-- nothing here changes a signal.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again.

create table if not exists public.rule_reviews (
  rule_id           text primary key check (rule_id ~ '^[a-z0-9-]{1,60}$'),
  note              text not null default '' check (char_length(note) <= 2000),
  reviewed_at       timestamptz,
  -- A fingerprint of the rule as it was when reviewed, so a later change to it can be pointed out.
  reviewed_version  text,
  updated_at        timestamptz not null default now()
);

-- Read and written only from the admin area (secret key). No policies, so nobody else can see it.
alter table public.rule_reviews enable row level security;
revoke all on public.rule_reviews from anon, authenticated;
grant select, insert, update, delete on public.rule_reviews to service_role;
