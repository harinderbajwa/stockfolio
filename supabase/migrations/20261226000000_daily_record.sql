-- Stockfolio: the daily record. Everything we work out for every stock we follow, saved once a day after
-- the close, and later how far off it was. Only the owner sees it (/admin/record).
-- Prices are kept as a part of that day's closing price (0.95 is 5% lower), never in dollars.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again.

-- What does not depend on the holding time: one row for each stock and day.
create table if not exists public.daily_readings (
  symbol       text not null check (symbol ~ '^[A-Z][A-Z0-9.-]{0,15}$'),
  -- The trading day whose close everything starts from.
  made_on      date not null,
  -- Raised when a formula or rule changes (RECORD_VERSION in src/lib/record.ts), so old and new can be told apart.
  version      smallint not null,
  -- The size of a usual day's move, and the "How bumpy is it?" label from 0 to 3. Null with under a year of prices.
  step         real check (step > 0),
  ride         smallint check (ride between 0 and 3),
  -- Half the width of the range for a week and a month, as a logarithm: the range runs from exp(-wide) to exp(wide).
  -- Other times ahead follow from step. Null when we give no range.
  wide5        real check (wide5 > 0),
  wide21       real check (wide21 > 0),
  -- Whether an earnings report was expected in that week and month. Null when we did not know.
  report5      boolean,
  report21     boolean,
  -- The usual move around an earnings report.
  report_move  real,
  -- The fall since the high of three months, for the stock and the S&P 500.
  fell         real,
  market_fell  real,
  -- The company letter, or the group for a bank, insurer or property trust, and the place among those we rate.
  letter       text,
  place        smallint,
  primary key (symbol, made_on)
);
create index if not exists daily_readings_day on public.daily_readings (made_on);

-- What does: one row for each holding time (0 a day, 1 days to weeks, 2 one to six months, 3 longer).
create table if not exists public.daily_signals (
  symbol       text not null,
  made_on      date not null,
  role         smallint not null check (role between 0 and 3),
  side         smallint not null check (side between -1 and 1),
  state        text not null,
  -- What the page says to someone who does not own it, owns it with a gain, and owns it with a loss.
  say_new      text not null,
  say_ahead    text not null,
  say_behind   text not null,
  -- The health check: its total, and the rules that spoke for (+) or against (-), as numbers from RULE_CODES.
  score        smallint not null,
  checks       smallint[] not null,
  -- Trend on the big, main and close-up chart: u, d, r, or - when it could not be read.
  trends       text not null,
  -- The two prices on the card, and the chance we gave each to be reached first.
  aim          real,
  stop         real,
  aim_chance   real,
  stop_chance  real,
  -- The same for an owner.
  own_aim      real,
  own_stop     real,
  own_aim_chance  real,
  own_stop_chance real,
  primary key (symbol, made_on, role),
  foreign key (symbol, made_on) references public.daily_readings (symbol, made_on)
);

-- What happened: one row for each time ahead, in trading days, filled in when that time is over.
create table if not exists public.daily_results (
  symbol       text not null,
  made_on      date not null,
  span         smallint not null check (span in (1, 5, 15, 21, 63, 126, 252)),
  end_on       date not null,
  -- The close on the last day, the highest and lowest price on the way, and the highest and lowest close.
  -- With these, any price someone could pick for a plan can be checked later. Null when no price was found.
  ended        real,
  high         real,
  low          real,
  high_close   real,
  low_close    real,
  -- Which came first for the holding time of this length: 1 the price to aim for, -1 the other one, 0 neither.
  first        smallint check (first between -1 and 1),
  own_first    smallint check (own_first between -1 and 1),
  primary key (symbol, made_on, span),
  foreign key (symbol, made_on) references public.daily_readings (symbol, made_on)
);
create index if not exists daily_results_day on public.daily_results (made_on, span);

-- Totals for each day, so the page does not have to go through millions of rows. Made from the tables above.
create table if not exists public.daily_scores (
  made_on      date not null,
  span         smallint not null,
  kind         text not null,
  -- The holding time, or -1 when it does not matter.
  role         smallint not null,
  part         text not null,
  n            integer not null,
  a            real,
  b            real,
  c            real,
  primary key (made_on, span, kind, role, part)
);

-- Written only by the functions below, which add and never change. No policies, so members can't see any of it.
alter table public.daily_readings enable row level security;
alter table public.daily_signals enable row level security;
alter table public.daily_results enable row level security;
alter table public.daily_scores enable row level security;
revoke all on public.daily_readings, public.daily_signals, public.daily_results, public.daily_scores from anon, authenticated, service_role;
grant select on public.daily_readings, public.daily_signals, public.daily_results, public.daily_scores to service_role;

-- Adds readings and results together, so a job that stops halfway never leaves a stock half saved.
create or replace function public.record_save(readings jsonb, signals jsonb, results jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare added integer;
begin
  -- A few days leave room for a weekend with a holiday. Older readings could be written with the result in hand.
  if exists (select 1 from jsonb_to_recordset(readings) as x(made_on date) where x.made_on < current_date - 5 or x.made_on > current_date) then
    raise exception 'Readings are saved when they are made';
  end if;
  with r as (
    insert into public.daily_readings
    select * from jsonb_populate_recordset(null::public.daily_readings, readings)
    on conflict do nothing returning symbol, made_on),
  s as (
    insert into public.daily_signals
    select x.* from jsonb_populate_recordset(null::public.daily_signals, signals) x join r using (symbol, made_on)
    on conflict do nothing)
  select count(*) into added from r;
  insert into public.daily_results
  select * from jsonb_populate_recordset(null::public.daily_results, results)
  on conflict do nothing;
  -- marks the totals of these days as out of date
  insert into public.daily_scores (made_on, span, kind, role, part, n)
  select distinct x.made_on, x.span, 'count', -1, 'all', -1 from jsonb_to_recordset(results) as x(made_on date, span smallint)
  on conflict (made_on, span, kind, role, part) do update set n = -1;
  return added;
end;
$$;

-- The stocks saved on a day, and every stock saved in the last year and a half: once followed, always followed,
-- or stocks that went badly could drop out.
create or replace function public.record_symbols(day date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'done', coalesce((select jsonb_agg(symbol) from public.daily_readings where made_on = day), '[]'::jsonb),
    'all', coalesce((select jsonb_agg(symbol) from (select distinct symbol from public.daily_readings where made_on > day - 550) x), '[]'::jsonb));
$$;

-- What is over and has no result yet, for some stocks. `due`: [{"span", "until"}], the last day a reading could start.
create or replace function public.record_due(symbols text[], due jsonb)
returns table (symbol text, made_on date, span smallint, side smallint, aim real, stop real, own_aim real, own_stop real)
language sql
stable
security definer
set search_path = ''
as $$
  select r.symbol, r.made_on, d.span, s.side, s.aim, s.stop, s.own_aim, s.own_stop
  from jsonb_to_recordset(due) as d(span smallint, until date)
  join public.daily_readings r on r.symbol = any (symbols) and r.made_on <= d.until
  left join public.daily_signals s on s.symbol = r.symbol and s.made_on = r.made_on
    and s.role = case d.span when 1 then 0 when 15 then 1 when 126 then 2 when 252 then 3 end
  where not exists (select 1 from public.daily_results x where x.symbol = r.symbol and x.made_on = r.made_on and x.span = d.span)
  -- the most one answer may hold through the API; the rest comes on the next run
  order by r.made_on, d.span, r.symbol limit 1000;
$$;

-- Works out the totals of days that got new results, a few at a time. Call it until it returns 0.
create or replace function public.record_totals()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare d record; made integer := 0;
begin
  for d in
    select t.made_on, t.span from public.daily_scores t where t.kind = 'count' and t.n = -1 order by t.made_on, t.span limit 10
  loop
    delete from public.daily_scores t where t.made_on = d.made_on and t.span = d.span;
    with got as materialized (
      select x.symbol, x.ended - 1 as move, ln(x.ended) as went, x.first, x.own_first, r.step, r.ride, r.letter,
        case d.span when 5 then r.wide5 when 21 then r.wide21 else 1.28 * r.step * sqrt(d.span) end as wide
      from public.daily_results x join public.daily_readings r using (symbol, made_on)
      where x.made_on = d.made_on and x.span = d.span and x.ended is not null),
    mean as (select avg(move) as all_moves from got),
    said as materialized (
      select g.*, s.role, s.side, s.state, s.say_new, s.say_ahead, s.say_behind, s.checks, s.aim_chance, s.stop_chance, s.own_aim_chance, s.own_stop_chance,
        s.role = case d.span when 1 then 0 when 15 then 1 when 126 then 2 when 252 then 3 end as own_span
      from got g join public.daily_signals s on s.symbol = g.symbol and s.made_on = d.made_on
      -- no longer than the holding time itself
      where d.span <= (array[1, 15, 126, 252])[s.role + 1])
    insert into public.daily_scores
    select d.made_on, d.span, y.* from (
      select 'count', -1, 'all', count(*)::integer, count(ended)::real, null::real, null::real from public.daily_results where made_on = d.made_on and span = d.span
      union all
      -- ranges: a ended inside, b ended above, c how much wider the range had to be to hold 8 in 10
      select 'range', -1, case when grouping(ride) = 1 then 'all' else ride::text end, count(*)::integer,
        count(*) filter (where abs(went) <= wide), count(*) filter (where went > wide), percentile_cont(0.8) within group (order by abs(went) / wide)
      from got where wide > 0 group by grouping sets ((), (ride))
      union all
      -- what we said: a the average move, b how much better than all stocks we follow
      select kind, role, part, count(*)::integer, avg(move), avg(move) - max(all_moves), null
      from said cross join mean cross join lateral (values ('side', side::text), ('new', say_new), ('ahead', say_ahead), ('behind', say_behind)) k(kind, part)
      group by kind, role, part
      union all
      select 'letter', -1, letter, count(*)::integer, avg(move), avg(move) - max(all_moves), null from got cross join mean where letter is not null group by letter
      union all
      -- each rule by itself, over its own holding time
      select 'check', role, k::text, count(*)::integer, avg(move), avg(move) - max(all_moves), null
      from said cross join mean cross join lateral unnest(checks) k where own_span group by role, k
      union all
      -- chances, in steps of 10 points: a what we said, b how often it happened
      select kind, role, least(9, floor(chance * 10))::text, count(*)::integer, avg(chance), avg(hit), null
      from said cross join lateral (values
        ('aim', case when state in ('signal', 'poor-rr', 'wait-trigger') then aim_chance end, (first = 1)::integer),
        ('stop', case when state in ('signal', 'poor-rr', 'wait-trigger') then stop_chance end, (first = -1)::integer),
        ('own-aim', own_aim_chance, (own_first = 1)::integer),
        ('own-stop', own_stop_chance, (own_first = -1)::integer)) k(kind, chance, hit)
      where own_span and chance is not null and hit is not null
      group by kind, role, least(9, floor(chance * 10))
    ) y;
    made := made + 1;
  end loop;
  return made;
end;
$$;

-- Everything the owner's page shows.
create or replace function public.record_report()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with last as (select max(made_on) as day from public.daily_scores where span = 1 and kind = 'range')
  select jsonb_build_object(
    'days', (select count(*) from (select distinct made_on from public.daily_readings) x),
    'first', (select min(made_on) from public.daily_readings),
    'last', (select max(made_on) from public.daily_readings),
    'stocks', (select count(*) from public.daily_readings where made_on = (select max(made_on) from public.daily_readings)),
    'results', (select coalesce(sum(n), 0) from public.daily_scores where kind = 'count' and n > 0),
    'missing', (select coalesce(sum(n - a), 0) from public.daily_scores where kind = 'count' and n > 0),
    'bytes', pg_total_relation_size('public.daily_readings') + pg_total_relation_size('public.daily_signals') + pg_total_relation_size('public.daily_results') + pg_total_relation_size('public.daily_scores'),
    'database', pg_database_size(current_database()),
    'totals', coalesce((select jsonb_agg(t) from (
      -- a day with more stocks counts for more
      select span, kind, role, part, count(*) as days, sum(n) as n,
        case when kind = 'range' then sum(a) else sum(a * n) / sum(n) end as a,
        case when kind = 'range' then sum(b) else sum(b * n) / sum(n) end as b,
        sum(c * n) / sum(n) as c
      from public.daily_scores where kind <> 'count' group by span, kind, role, part) t), '[]'::jsonb),
    'daily', coalesce((select jsonb_agg(t order by t.day) from (
      select made_on as day, n, a, b, c from public.daily_scores where span = 1 and kind = 'range' and part = 'all' order by made_on desc limit 60) t), '[]'::jsonb),
    'surprises', coalesce((select jsonb_agg(t) from (
      select x.symbol, x.made_on, x.end_on, x.ended, (ln(x.ended) / r.step)::real as steps, r.report5 as report
      from public.daily_results x join public.daily_readings r using (symbol, made_on)
      where x.span = 1 and x.made_on = (select day from last) and x.ended is not null and r.step > 0
      order by abs(ln(x.ended) / r.step) desc limit 8) t), '[]'::jsonb));
$$;

-- How much room the whole database takes, so the job can stop in time.
create or replace function public.record_room()
returns bigint language sql stable security definer set search_path = '' as $$ select pg_database_size(current_database()) $$;

do $$ declare f text; begin
  foreach f in array array['record_save(jsonb, jsonb, jsonb)', 'record_symbols(date)', 'record_due(text[], jsonb)', 'record_totals()', 'record_report()', 'record_room()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
