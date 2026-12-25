-- Stockfolio: plans that members write themselves.
-- For each stock: why they want to own it, what they will do when something happens, and what should make
-- them look again. The plan job (/api/cron/plans) checks those things once a day and emails them. Every
-- reason, answer and decision is kept with the day and the price in plan_log, and nothing is written over.
-- It also adds the switch under Admin that says which version everyone sees.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again.

create table if not exists public.member_plans (
  user_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  symbol             text not null check (symbol ~ '^[A-Z][A-Z0-9.-]{0,15}$'),
  why                text not null default '' check (length(why) <= 2000),
  then_do            text not null default '' check (length(then_do) <= 2000),
  emails             boolean not null default true,
  -- When they last answered "Is your reason still true?". What happened after it still needs a look.
  answered_at        timestamptz,
  -- Set by the database: when the plan began, and when the reason was last changed.
  created_at         timestamptz not null default now(),
  why_at             timestamptz not null default now(),
  unsubscribe_token  uuid not null default gen_random_uuid(),
  primary key (user_id, symbol)
);
create unique index if not exists member_plans_unsubscribe_token on public.member_plans (unsubscribe_token);

create table if not exists public.plan_watches (
  user_id    uuid not null default auth.uid(),
  symbol     text not null,
  kind       text not null,
  value      text not null check (length(value) <= 300),
  -- Set by the database and the job: since when we watch, and what happened.
  set_at     timestamptz not null default now(),
  hit_at     timestamptz,
  hit_text   text,
  -- The report or filing it was about, so the next one counts again.
  hit_ref    text,
  mailed_at  timestamptz,
  primary key (user_id, symbol, kind),
  foreign key (user_id, symbol) references public.member_plans (user_id, symbol) on delete cascade,
  constraint plan_watches_value check (case kind
    when 'below'  then value ~ '^\d{1,8}(\.\d{1,6})?$' and value !~ '^[0.]+$'
    when 'above'  then value ~ '^\d{1,8}(\.\d{1,6})?$' and value !~ '^[0.]+$'
    when 'sales'  then value ~ '^-?\d{1,4}(\.\d{1,2})?$'
    when 'letter' then value in ('C', 'D', 'E')
    when 'boss'   then value = 'yes'
    when 'ask'    then length(trim(value)) > 0
    when 'date'   then value ~ '^20\d\d-[01]\d-[0-3]\d$'
    else false end)
);

create table if not exists public.plan_log (
  id       bigint generated always as identity primary key,
  user_id  uuid not null default auth.uid(),
  symbol   text not null,
  at       timestamptz not null default now(),
  kind     text not null check (kind in ('reason', 'happened', 'answer', 'decision')),
  text     text not null check (length(text) between 1 and 2000),
  price    numeric check (price > 0 and price < 10000000),
  -- Whether they owned it then, and how long they planned to hold.
  owned    boolean,
  hold_for text check (hold_for in ('day', 'short', 'medium', 'long')),
  foreign key (user_id, symbol) references public.member_plans (user_id, symbol) on delete cascade
);
create index if not exists plan_log_plan on public.plan_log (user_id, symbol, at);

alter table public.member_plans enable row level security;
alter table public.plan_watches enable row level security;
alter table public.plan_log enable row level security;

-- Members see and manage only their own.
drop policy if exists "Members manage their own plans" on public.member_plans;
create policy "Members manage their own plans" on public.member_plans for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "Members manage their own watches" on public.plan_watches;
create policy "Members manage their own watches" on public.plan_watches for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "Members read their own record" on public.plan_log;
create policy "Members read their own record" on public.plan_log for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "Members add to their own record" on public.plan_log;
create policy "Members add to their own record" on public.plan_log for insert to authenticated
  with check ((select auth.uid()) = user_id and kind <> 'happened');

-- The other columns stay server-side. The record can be added to but not changed; deleting a plan deletes its record.
revoke all on public.member_plans, public.plan_watches, public.plan_log from anon, authenticated;
grant select, delete on public.member_plans to authenticated;
grant insert (symbol, why, then_do, emails), update (symbol, why, then_do, emails, answered_at) on public.member_plans to authenticated;
grant select, delete on public.plan_watches to authenticated;
grant insert (symbol, kind, value), update (symbol, kind, value) on public.plan_watches to authenticated;
grant select on public.plan_log to authenticated;
grant insert (symbol, kind, text, price, owned, hold_for) on public.plan_log to authenticated;
grant select, update, delete on public.member_plans to service_role;
grant select, update on public.plan_watches to service_role;
grant select, insert on public.plan_log to service_role;

create or replace function public.member_plans_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.member_plans where user_id = new.user_id and symbol = new.symbol)
       and (select count(*) from public.member_plans where user_id = new.user_id) >= 200 then
      raise exception 'You can keep up to 200 plans.';
    end if;
  elsif new.why is distinct from old.why then
    new.why_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists member_plans_before_write on public.member_plans;
create trigger member_plans_before_write before insert or update on public.member_plans
  for each row execute function public.member_plans_before_write();

-- A changed value, or the same one set again after it happened, starts fresh. The job's own updates do not.
create or replace function public.plan_watches_before_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.value is distinct from old.value
     or (old.hit_at is not null and new.hit_at is not distinct from old.hit_at and new.mailed_at is not distinct from old.mailed_at) then
    new.set_at := now();
    new.hit_at := null;
    new.hit_text := null;
    new.hit_ref := null;
    new.mailed_at := null;
  end if;
  return new;
end;
$$;
drop trigger if exists plan_watches_before_update on public.plan_watches;
create trigger plan_watches_before_update before update on public.plan_watches
  for each row execute function public.plan_watches_before_update();

create or replace function public.plan_log_before_insert()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.plan_log where user_id = new.user_id and symbol = new.symbol) >= 1000 then
    raise exception 'This record is full.';
  end if;
  return new;
end;
$$;
drop trigger if exists plan_log_before_insert on public.plan_log;
create trigger plan_log_before_insert before insert on public.plan_log
  for each row execute function public.plan_log_before_insert();

-- Which version everyone sees. Without this row the site keeps running the version with signals.
insert into public.features (key, enabled, label, description, sort) values
  ('member_plans', true, 'Plans members write', 'Charts, Portfolio and emails show research and the member''s own plan, without telling anyone what to do.', 6)
on conflict (key) do nothing;
