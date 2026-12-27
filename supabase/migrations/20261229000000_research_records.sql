-- Stockfolio: research records. What our research says about a stock, saved with a date, a number and its sources.
-- Every member reads the same record. There is nothing in it about any member, and it can't be changed or deleted.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again.

create table if not exists public.research_records (
  symbol     text not null check (symbol ~ '^[A-Z][A-Z0-9.-]{0,15}$'),
  -- 1 for a stock's first record, then 2, 3 and so on.
  no         integer not null check (no > 0),
  -- The trading day whose close everything starts from.
  made_on    date not null,
  -- RESEARCH_VERSION in src/lib/chart-rules/research.js: which of our rules made it.
  rules      smallint not null,
  -- What has to change for a new record before a week is over (researchKey in the same file).
  key        text not null,
  -- ResearchRecord in the same file.
  content    jsonb not null,
  saved_at   timestamptz not null default now(),
  primary key (symbol, no),
  unique (symbol, made_on)
);

-- Members read. Nobody writes, except through the function below, which only adds.
alter table public.research_records enable row level security;
revoke all on public.research_records from public, anon, authenticated, service_role;
grant select on public.research_records to authenticated, service_role;
drop policy if exists "Members read research records" on public.research_records;
create policy "Members read research records" on public.research_records for select to authenticated using (true);

create or replace function public.research_keep()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Research records are never changed or deleted';
end;
$$;
drop trigger if exists research_keep on public.research_records;
create trigger research_keep before update or delete or truncate on public.research_records
  for each statement execute function public.research_keep();

-- The newest record of some stocks, to see which need a new one.
create or replace function public.research_last(symbols text[])
returns table (symbol text, made_on date, key text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct on (r.symbol) r.symbol, r.made_on, r.key
  from public.research_records r where r.symbol = any (symbols)
  order by r.symbol, r.no desc;
$$;

-- Adds records and gives each its number. One that is not newer than the stock's last record is left out.
create or replace function public.research_save(records jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare added integer;
begin
  -- one at a time, so two runs never pick the same number
  perform pg_advisory_xact_lock(hashtext('research_records'));
  -- A few days leave room for a weekend with a holiday. Older ones could be written knowing what came after.
  if exists (select 1 from jsonb_to_recordset(records) as x(made_on date) where x.made_on is null or x.made_on < current_date - 5 or x.made_on > current_date) then
    raise exception 'Research records are saved when they are made';
  end if;
  insert into public.research_records (symbol, no, made_on, rules, key, content)
  select x.symbol, coalesce(l.no, 0) + 1, x.made_on, x.rules, x.key, x.content
  from jsonb_to_recordset(records) as x(symbol text, made_on date, rules smallint, key text, content jsonb)
  left join lateral (select r.no, r.made_on from public.research_records r where r.symbol = x.symbol order by r.no desc limit 1) l on true
  where l.made_on is null or l.made_on < x.made_on
  on conflict do nothing;
  get diagnostics added = row_count;
  return added;
end;
$$;

revoke execute on function public.research_last(text[]), public.research_save(jsonb), public.research_keep() from public, anon, authenticated;
grant execute on function public.research_last(text[]), public.research_save(jsonb) to service_role;
