-- Stockfolio: watchlists. Each user keeps their own named lists of tickers.
-- Run this once in Supabase > SQL Editor (or with `supabase db push`).

create table if not exists public.watchlists (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  symbols     text[] not null default '{}'
              check (cardinality(symbols) <= 100
                     and array_to_string(symbols, ',') ~ '^([A-Z][A-Z0-9.-]{0,15}(,|$))*$'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create unique index if not exists watchlists_user_name on public.watchlists (user_id, lower(btrim(name)));
create index if not exists watchlists_user on public.watchlists (user_id, created_at);

alter table public.watchlists enable row level security;

-- Users see and change only their own lists. Not even the admin can read other people's.
drop policy if exists "Users manage their own watchlists" on public.watchlists;
create policy "Users manage their own watchlists"
  on public.watchlists for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.watchlists to authenticated;

-- Keep updated_at current, and cap each user at 50 lists.
create or replace function public.watchlists_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' and (select count(*) from public.watchlists where user_id = new.user_id) >= 50 then
    raise exception 'You can keep up to 50 watchlists.';
  end if;
  return new;
end;
$$;

drop trigger if exists watchlists_before_write on public.watchlists;
create trigger watchlists_before_write
  before insert or update on public.watchlists
  for each row execute function public.watchlists_before_write();
