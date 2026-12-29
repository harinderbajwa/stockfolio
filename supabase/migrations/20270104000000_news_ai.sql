-- Stockfolio: whether a piece of news is good or bad for a company, judged by AI. Its switch in Admin (off until the
-- owner turns it on), what it said, and its daily limit.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again, and does not change the switch
-- once it is there. Until it is run the page goes by the words of the headlines.

insert into public.features (key, enabled, label, description, sort) values
  ('news_ai', false, 'News judged by AI', 'On Charts, an AI says whether a piece of news is good or bad for the company. While this is off, the words of the headline decide. With ANTHROPIC_API_KEY in Vercel the AI already works in the background: see how it does under Admin > News before you turn this on.', 8)
on conflict (key) do nothing;

-- One row for each company, with its events of the last two weeks. Public headlines only, nothing about members.
create table if not exists public.news_judged (
  symbol  text primary key check (symbol ~ '^[A-Z][A-Z0-9.-]{0,15}$'),
  -- All its headlines between these two were judged.
  since   timestamptz not null,
  until   timestamptz not null,
  events  jsonb not null check (jsonb_typeof(events) = 'array' and pg_column_size(events) < 200000)
);
alter table public.news_judged enable row level security;
revoke all on public.news_judged from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.news_judged to service_role;

create table if not exists public.news_ai_use (
  day    date primary key,
  calls  integer not null
);
alter table public.news_ai_use enable row level security;
revoke all on public.news_ai_use from public, anon, authenticated, service_role;

-- Counts one call, or says no when the day's limit is reached.
create or replace function public.news_ai_take(most integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'America/New_York')::date; n integer;
begin
  delete from public.news_ai_use u where u.day < today - 30;
  insert into public.news_ai_use as u (day, calls) values (today, 1)
  on conflict (day) do update set calls = u.calls + 1 where u.calls < most returning u.calls into n;
  return n is not null;
end;
$$;
revoke execute on function public.news_ai_take(integer) from public, anon, authenticated;
grant execute on function public.news_ai_take(integer) to service_role;
notify pgrst, 'reload schema';
