-- Stockfolio: conditions that count only together, in the plans members write.
-- A plan can now wait until everything it watches is true at once, and watch two more things: sales that
-- grow fast enough, and a fall of the S&P 500. Needs 20261226100000_member_plans.sql first.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again.

alter table public.member_plans add column if not exists together boolean not null default false;
grant insert (together), update (together) on public.member_plans to authenticated;

alter table public.plan_watches drop constraint if exists plan_watches_value;
alter table public.plan_watches add constraint plan_watches_value check (case kind
  when 'below'  then value ~ '^\d{1,8}(\.\d{1,6})?$' and value !~ '^[0.]+$'
  when 'above'  then value ~ '^\d{1,8}(\.\d{1,6})?$' and value !~ '^[0.]+$'
  when 'sales'  then value ~ '^-?\d{1,4}(\.\d{1,2})?$'
  when 'grows'  then value ~ '^-?\d{1,4}(\.\d{1,2})?$'
  when 'market' then value ~ '^\d{1,2}(\.\d{1,2})?$' and value !~ '^[0.]+$'
  when 'letter' then value in ('C', 'D', 'E')
  when 'boss'   then value = 'yes'
  when 'ask'    then length(trim(value)) > 0
  when 'date'   then value ~ '^20\d\d-[01]\d-[0-3]\d$'
  else false end);

-- Whoever changes between "any" and "all" starts fresh: what happened before stays in the record only.
-- Members may not write these columns themselves, so the database does it for their own plan.
create or replace function public.member_plans_together()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.plan_watches set set_at = now(), hit_at = null, hit_text = null, hit_ref = null, mailed_at = null
    where user_id = new.user_id and symbol = new.symbol;
  return null;
end;
$$;
revoke all on function public.member_plans_together() from public, anon, authenticated;
drop trigger if exists member_plans_together on public.member_plans;
create trigger member_plans_together after update on public.member_plans
  for each row when (new.together is distinct from old.together) execute function public.member_plans_together();
