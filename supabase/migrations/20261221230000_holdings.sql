-- Stockfolio: which stocks a member owns.
-- One optional answer per stock: "Do you own this?", with the price paid, the number of
-- shares, and how much (more) the member would put into it. Everything but the yes or no
-- can be left empty.
-- The chart page and the alert emails use it to give advice that fits. No row means the
-- member has not said, and they get the general signal.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again.

create table if not exists public.holdings (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  symbol      text not null check (symbol ~ '^[A-Z][A-Z0-9.-]{0,15}$'),
  owns        boolean not null,
  paid        numeric check (paid > 0 and paid < 10000000),
  updated_at  timestamptz not null default now(),
  primary key (user_id, symbol),
  check (owns or paid is null)
);

alter table public.holdings add column if not exists shares numeric
  check (shares is null or (owns and shares > 0 and shares < 1000000000));
alter table public.holdings add column if not exists budget numeric
  check (budget > 0 and budget < 1000000000000);

alter table public.holdings enable row level security;

-- Members see and change only their own answers. Not even the admin can read other people's.
drop policy if exists "Users manage their own holdings" on public.holdings;
create policy "Users manage their own holdings"
  on public.holdings for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on public.holdings from anon, authenticated;
grant select, insert, update, delete on public.holdings to authenticated;
-- The alert job reads answers with the secret key.
grant select on public.holdings to service_role;

-- Keep updated_at current, and cap each member at 1000 stocks. Saving a new answer for a
-- stock that already has one (an upsert) is always allowed.
create or replace function public.holdings_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT'
     and not exists (select 1 from public.holdings where user_id = new.user_id and symbol = new.symbol)
     and (select count(*) from public.holdings where user_id = new.user_id) >= 1000 then
    raise exception 'You can save up to 1000 stocks.';
  end if;
  return new;
end;
$$;

drop trigger if exists holdings_before_write on public.holdings;
create trigger holdings_before_write
  before insert or update on public.holdings
  for each row execute function public.holdings_before_write();
