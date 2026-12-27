-- Stockfolio: the lists of "Find stocks" (/find), saved once a week, so that everyone can see how they did.
-- One row for each stock of the scorecard: which of our questions had the answer yes that day. Any list can be
-- put together again from it. How each stock did comes from the scorecard, as a part of the starting price.
-- Needs 20261223120000_saved_ranges.sql first. Run this in Supabase > SQL Editor (or with `supabase db push`).
-- It is safe to run again.

create table if not exists public.found_stocks (
  symbol    text not null check (symbol ~ '^[A-Z][A-Z0-9.-]{0,15}$'),
  -- The trading day it was saved for, the same as in saved_ranges.
  made_on   date not null,
  -- One bit for each question (`bit` in src/lib/chart-rules/find.js): yes, and whether we could tell at all.
  yes       smallint not null check (yes >= 0),
  known     smallint not null check (known >= 0 and yes & known = yes),
  -- Which version of the questions (FIND_VERSION).
  version   smallint not null,
  saved_at  timestamptz not null default now(),
  primary key (symbol, made_on)
);

-- Anyone may read it. Only the job (secret key) adds to it, and nobody changes or deletes it.
alter table public.found_stocks enable row level security;
drop policy if exists "Anyone can read the saved lists" on public.found_stocks;
create policy "Anyone can read the saved lists" on public.found_stocks for select to anon, authenticated using (true);
revoke all on public.found_stocks from anon, authenticated, service_role;
grant select on public.found_stocks to anon, authenticated;
grant select, insert on public.found_stocks to service_role;

-- Never written afterwards, when the result is known.
create or replace function public.keep_found_stocks()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op <> 'INSERT' then raise exception 'Saved lists are never changed'; end if;
  if new.made_on < current_date - 5 or new.made_on > current_date then raise exception 'Lists are saved when they are made'; end if;
  new.saved_at := now();
  return new;
end;
$$;
drop trigger if exists keep_found_stocks on public.found_stocks;
create trigger keep_found_stocks before insert or update or delete on public.found_stocks
  for each row execute function public.keep_found_stocks();

-- How the lists with all of these answers did in three months, next to all stocks of the same weeks. The usual
-- (middle) stock of each week, and then the average week. Weeks with fewer than 5 stocks on the list are left out.
create or replace function public.found_score(want int)
returns table (saved_weeks bigint, first_day date, weeks bigint, stocks numeric, list numeric, everyone numeric, better bigint)
language sql stable set search_path = '' as $$
  with ended as (
    select f.made_on, r.ended, f.yes & want = want as hit
    from public.found_stocks f join public.saved_ranges r on r.symbol = f.symbol and r.made_on = f.made_on and r.span = 63
    where r.ended is not null
  ), week as (
    select made_on, count(*) filter (where hit) as n,
      percentile_cont(0.5) within group (order by ended) filter (where hit) as list,
      percentile_cont(0.5) within group (order by ended) as everyone
    from ended group by made_on having count(*) filter (where hit) >= 5
  )
  select (select count(distinct made_on) from public.found_stocks), (select min(made_on) from public.found_stocks),
    count(*), round(avg(n), 0), round(avg(list)::numeric, 4), round(avg(everyone)::numeric, 4), count(*) filter (where list > everyone)
  from week;
$$;
revoke all on function public.found_score(int) from public;
grant execute on function public.found_score(int) to anon, authenticated, service_role;
notify pgrst, 'reload schema';
