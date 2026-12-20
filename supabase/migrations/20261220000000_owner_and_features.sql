-- Stockfolio: one owner account runs the admin area, and the owner can switch features on and off.
-- Run this in Supabase > SQL Editor after the first migration (or with `supabase db push`).

-- 1. Exactly one admin: the owner. Keep the earliest admin, demote any others.
update public.profiles set role = 'user'
where role = 'admin'
  and id <> (select id from public.profiles where role = 'admin' order by created_at limit 1);

create unique index if not exists profiles_single_owner
  on public.profiles ((role)) where role = 'admin';

-- 2. Feature switches. Everyone signed in can read them; only the admin area (secret key) changes them.
create table if not exists public.features (
  key         text primary key,
  enabled     boolean not null default true,
  label       text not null,
  description text not null default '',
  sort        int not null default 0,
  updated_at  timestamptz not null default now()
);

alter table public.features enable row level security;

drop policy if exists "Anyone can read feature switches" on public.features;
create policy "Anyone can read feature switches"
  on public.features for select
  to anon, authenticated
  using (true);

insert into public.features (key, label, description, sort) values
  ('signups',      'New sign-ups',     'Let visitors create their own accounts. When off, only people you invite can join.', 1),
  ('compare',      'Compare tickers',  'Overlay a second ticker on the chart.', 2),
  ('csv_import',   'CSV import',       'Let members chart their own price files.', 3),
  ('price_levels', 'Price levels',     'Let members mark support and resistance lines.', 4),
  ('signals',      'Signals panel',    'Show the trend, momentum and crossover summary beside the chart.', 5)
on conflict (key) do nothing;

-- 3. Emails the owner has invited. Written only from the admin area (secret key); no policies, so
--    nobody else can read or add to it.
create table if not exists public.invites (
  email       text primary key,
  created_at  timestamptz not null default now()
);
alter table public.invites enable row level security;

-- 4. Enforce the sign-up switch in the database too, so it can't be bypassed by calling
--    Supabase directly. Invited emails and the very first account still get in.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  has_owner boolean := exists (select 1 from public.profiles where role = 'admin');
begin
  if has_owner
     and not coalesce((select enabled from public.features where key = 'signups'), true)
     and not exists (select 1 from public.invites where email = lower(new.email)) then
    raise exception 'Sign-ups are closed' using errcode = 'P0001';
  end if;
  delete from public.invites where email = lower(new.email);

  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    coalesce(new.email, ''),
    nullif(new.raw_user_meta_data ->> 'full_name', ''),
    case when has_owner then 'user' else 'admin' end
  );
  return new;
end;
$$;
