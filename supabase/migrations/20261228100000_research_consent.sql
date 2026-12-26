-- Stockfolio: a member's own, separate choice about research, and the only way research may count what they decided.
-- Nobody takes part until they say yes on their account page, and they can stop at any time. Every choice is kept
-- with its day and the exact text they saw, and goes when the account is deleted.
-- Needs 20261226200000_decision_reviews.sql first. Run this in Supabase > SQL Editor (or with `supabase db push`).
-- It is safe to run again.

create table if not exists public.research_choices (
  id       bigint generated always as identity primary key,
  user_id  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  joined   boolean not null,
  wording  text not null check (length(wording) between 1 and 2000),
  said_at  timestamptz not null default now()
);
create index if not exists research_choices_member on public.research_choices (user_id, id);
alter table public.research_choices enable row level security;
drop policy if exists "Members read their own choices" on public.research_choices;
create policy "Members read their own choices" on public.research_choices for select to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.research_choices from anon, authenticated, service_role;
grant select on public.research_choices to authenticated;
-- Written by the site, so that the text is the one that was on the screen. A choice is added, never changed.
grant select, insert on public.research_choices to service_role;

-- Counts of decisions, for research. The rules are here so that a report can't forget one:
--   only members whose last choice was yes;
--   no written text at all: `text` is used only when it is one of our own buttons, reasons and notes never;
--   no stock, date, price or person;
--   a line needs at least 20 different members, otherwise it is left out.
-- Any new research number needs a function like this one. Do not read plan_log for research in another way.
create or replace function public.research_decisions()
returns table (decision text, sure text, turned_out text, members bigint, decisions bigint)
language sql stable set search_path = '' as $$
  with joined as (
    select user_id from (select distinct on (user_id) user_id, joined from public.research_choices order by user_id, id desc) last where last.joined
  )
  select d.text, coalesce(d.sure, 'not said'), coalesce(r.text, 'not said'), count(distinct d.user_id), count(*)
  from public.plan_log d
  join joined j on j.user_id = d.user_id
  left join lateral (select x.text from public.plan_log x where x.about = d.id and x.kind = 'review' order by x.id desc limit 1) r on true
  where d.kind = 'decision'
    and d.text in ('Keep it', 'Buy more', 'Sell some', 'Sell all', 'Not yet', 'Buy it', 'Don’t buy')
  group by 1, 2, 3
  having count(distinct d.user_id) >= 20
$$;
revoke all on function public.research_decisions() from public, anon, authenticated;
grant execute on function public.research_decisions() to service_role;
