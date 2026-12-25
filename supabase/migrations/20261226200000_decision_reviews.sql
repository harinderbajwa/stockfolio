-- Stockfolio: looking back on what members decided.
-- With each decision they can now say how sure they were and why. When the time they planned to hold for has
-- passed, the Portfolio page asks whether that reason turned out to be true, and keeps the answer as a new
-- line in plan_log. As before, lines are only ever added and only the member can read them.
-- Needs 20261226100000_member_plans.sql first. Run this in Supabase > SQL Editor (or with `supabase db push`).
-- It is safe to run again.

alter table public.plan_log
  add column if not exists sure  text check (sure in ('very', 'fairly', 'guess')),
  add column if not exists why   text check (length(why) between 1 and 500),
  -- The decision that a review is about.
  add column if not exists about bigint references public.plan_log (id) on delete cascade;
create index if not exists plan_log_about on public.plan_log (about) where about is not null;

alter table public.plan_log drop constraint if exists plan_log_kind_check;
alter table public.plan_log add constraint plan_log_kind_check check (kind in ('reason', 'happened', 'answer', 'decision', 'review'));
alter table public.plan_log drop constraint if exists plan_log_review_check;
alter table public.plan_log add constraint plan_log_review_check check (
  (kind = 'review') = (about is not null)
  and (kind = 'decision' or (sure is null and why is null))
  and (kind <> 'review' or text in ('Yes', 'No', 'Not sure')));

grant insert (sure, why, about) on public.plan_log to authenticated;

create or replace function public.plan_log_before_insert()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.plan_log where user_id = new.user_id and symbol = new.symbol) >= 1000 then
    raise exception 'This record is full.';
  end if;
  if new.about is not null and not exists (
    select 1 from public.plan_log where id = new.about and kind = 'decision' and user_id = new.user_id and symbol = new.symbol) then
    raise exception 'That decision is not in this record.';
  end if;
  return new;
end;
$$;
