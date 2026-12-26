-- Stockfolio: what our research showed when a member decided, kept with the decision.
-- It is written together with the decision and, like every line of plan_log, never changed afterwards. When the
-- member looks back they see it before the outcome, and say whether they would decide the same again.
-- Needs 20261226200000_decision_reviews.sql first. Run this in Supabase > SQL Editor (or with `supabase db push`).
-- It is safe to run again.

alter table public.plan_log
  -- Our research at that moment, the same for every member. See src/lib/known.ts.
  add column if not exists facts jsonb check (jsonb_typeof(facts) = 'object' and length(facts::text) <= 12000);

alter table public.plan_log drop constraint if exists plan_log_kind_check;
alter table public.plan_log add constraint plan_log_kind_check check (kind in ('reason', 'happened', 'answer', 'decision', 'review', 'again'));
alter table public.plan_log drop constraint if exists plan_log_review_check;
alter table public.plan_log add constraint plan_log_review_check check (
  (kind in ('review', 'again')) = (about is not null)
  and (kind = 'decision' or (sure is null and why is null and facts is null))
  and (kind not in ('review', 'again') or text in ('Yes', 'No', 'Not sure')));

grant insert (facts) on public.plan_log to authenticated;
