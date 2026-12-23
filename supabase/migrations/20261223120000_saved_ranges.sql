-- Stockfolio: the public scorecard (/scorecard). Every price range we save, and where the price ended up.
-- Everything is kept as a part of the starting price (0.95 is 5% lower), so no prices are published.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again.

create table if not exists public.saved_ranges (
  symbol     text not null check (symbol ~ '^[A-Z][A-Z0-9.-]{0,15}$'),
  -- The trading day whose close the range starts from.
  made_on    date not null,
  -- How far ahead, in trading days: a week, a month, three months.
  span       smallint not null check (span in (5, 21, 63)),
  low        numeric(9, 5) not null check (low > 0 and low < 1),
  high       numeric(9, 5) not null check (high > 1),
  -- The "How bumpy is it?" label that day, from 0 (calm) to 3 (very bumpy).
  ride       smallint not null check (ride between 0 and 3),
  -- What was known about an earnings report in this time: 'yes', 'no', or 'unknown' (no date set yet).
  -- Null for three months, where the range does not look at reports.
  report     text check (report in ('yes', 'no', 'unknown')),
  -- Which version of the formula made it (RANGE_VERSION in src/lib/scorecard.ts).
  version    smallint not null,
  saved_at   timestamptz not null default now(),
  -- Filled in once, when the time is over.
  end_on     date,
  ended      numeric(9, 5) check (ended > 0),
  scored_at  timestamptz,
  result     text generated always as (case
    when scored_at is null then null
    when ended is null then 'missing'
    when ended < low then 'below'
    when ended > high then 'above'
    else 'inside' end) stored,
  primary key (symbol, made_on, span)
);
create index if not exists saved_ranges_open on public.saved_ranges (span, made_on) where scored_at is null;

-- Anyone may read the scorecard. Only the job (secret key) adds to it, and nobody may delete through the API.
alter table public.saved_ranges enable row level security;
drop policy if exists "Anyone can read the scorecard" on public.saved_ranges;
create policy "Anyone can read the scorecard" on public.saved_ranges for select to anon, authenticated using (true);
revoke all on public.saved_ranges from anon, authenticated, service_role;
grant select on public.saved_ranges to anon, authenticated;
grant select, insert, update on public.saved_ranges to service_role;

-- A saved range stays as it was. The only change allowed is filling in how it ended, once.
create or replace function public.keep_saved_ranges()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    -- A few days leave room for a weekend with a holiday. Older ranges could be written with the result in hand.
    if new.made_on < current_date - 5 or new.made_on > current_date then raise exception 'Ranges are saved when they are made'; end if;
    new.saved_at := now();
    new.end_on := null; new.ended := null; new.scored_at := null;
    return new;
  end if;
  if tg_op = 'DELETE' then raise exception 'Saved ranges are never deleted'; end if;
  if old.scored_at is not null
     or (new.symbol, new.made_on, new.span, new.low, new.high, new.ride, new.report, new.version, new.saved_at)
        is distinct from (old.symbol, old.made_on, old.span, old.low, old.high, old.ride, old.report, old.version, old.saved_at) then
    raise exception 'Saved ranges are never changed';
  end if;
  return new;
end;
$$;
drop trigger if exists keep_saved_ranges on public.saved_ranges;
create trigger keep_saved_ranges before insert or update or delete on public.saved_ranges
  for each row execute function public.keep_saved_ranges();

-- Fills in many results at once: [{"symbol", "made_on", "span", "end_on", "ended"}], ended null when no price was found.
create or replace function public.score_ranges(results jsonb)
returns integer
language sql
set search_path = ''
as $$
  with done as (
    update public.saved_ranges r set end_on = x.end_on, ended = x.ended, scored_at = now()
    from jsonb_to_recordset(results) as x(symbol text, made_on date, span smallint, end_on date, ended numeric)
    where r.symbol = x.symbol and r.made_on = x.made_on and r.span = x.span and r.scored_at is null
    returning 1)
  select count(*)::integer from done;
$$;
revoke all on function public.score_ranges(jsonb) from public, anon, authenticated;
grant execute on function public.score_ranges(jsonb) to service_role;

-- The totals the page shows: per time ahead, and split by bumpiness, by what was known about reports and by week.
create or replace function public.scorecard()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'groups', coalesce((select jsonb_agg(g) from (
      select span, ride, report, made_on,
        case when grouping(ride) = 0 then 'ride' when grouping(report) = 0 then 'report' when grouping(made_on) = 0 then 'week' else 'all' end as by,
        count(*) as saved,
        count(*) filter (where result = 'inside') as inside,
        count(*) filter (where result = 'above') as above,
        count(*) filter (where result = 'below') as below,
        count(*) filter (where result = 'missing') as missing,
        min(made_on) as first, max(made_on) as last,
        count(distinct made_on) filter (where result in ('inside', 'above', 'below')) as weeks,
        round(percentile_cont(0.5) within group (order by low)::numeric, 4) as low,
        round(percentile_cont(0.5) within group (order by high)::numeric, 4) as high
      from public.saved_ranges
      group by grouping sets ((span), (span, ride), (span, report), (span, made_on))
    ) g), '[]'::jsonb),
    'misses', coalesce((select jsonb_agg(m) from (
      -- the worst one of each stock, or a single stock could fill the list
      select symbol, made_on, span, low, high, ended, end_on, result from (
        select distinct on (symbol) *, greatest(ended / high, low / ended) as off from public.saved_ranges
        where result in ('above', 'below') order by symbol, greatest(ended / high, low / ended) desc, made_on
      ) worst order by off desc, symbol limit 10
    ) m), '[]'::jsonb));
$$;
revoke all on function public.scorecard() from public;
grant execute on function public.scorecard() to anon, authenticated, service_role;
notify pgrst, 'reload schema';
