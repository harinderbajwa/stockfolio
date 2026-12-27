-- Stockfolio: the Research AI. Its switch in Admin (off until the owner turns it on), its saved answers and its daily limit.
-- Needs 20261229000000_research_records.sql first. Run this in Supabase > SQL Editor (or with `supabase db push`).
-- It is safe to run again, and does not change the switch once it is there.

insert into public.features (key, enabled, label, description, sort) values
  ('research_ai', false, 'Research AI', 'Members can ask questions about our saved research on a stock, answered by AI. Needs ANTHROPIC_API_KEY in Vercel. Have a lawyer look at it before you turn it on.', 7)
on conflict (key) do nothing;

-- One answer for each question about a record, the same for every member. The question is only a fingerprint
-- (SHA-256), and there is no trace of who asked.
create table if not exists public.research_answers (
  symbol    text not null,
  no        integer not null,
  -- AI_VERSION in src/lib/research-ai/rules.mjs.
  version   smallint not null,
  question  text not null check (question ~ '^[0-9a-f]{64}$'),
  answer    jsonb not null,
  made_at   timestamptz not null default now(),
  primary key (symbol, no, version, question),
  foreign key (symbol, no) references public.research_records (symbol, no)
);
alter table public.research_answers enable row level security;
revoke all on public.research_answers from public, anon, authenticated, service_role;
grant select, insert on public.research_answers to service_role;

-- How many answers a member had the AI write on a day. Never what they asked. Kept for a week.
create table if not exists public.research_ai_use (
  day      date not null,
  user_id  uuid not null references auth.users (id) on delete cascade,
  uses     integer not null,
  primary key (day, user_id)
);
alter table public.research_ai_use enable row level security;
revoke all on public.research_ai_use from public, anon, authenticated, service_role;
grant select on public.research_ai_use to authenticated;
drop policy if exists "Members read their own count" on public.research_ai_use;
create policy "Members read their own count" on public.research_ai_use for select to authenticated using ((select auth.uid()) = user_id);

-- Counts one use, or says no when the member or everyone together is at the limit of the day.
create or replace function public.research_ai_take(member uuid, "each" integer, everyone integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare today date := (now() at time zone 'America/New_York')::date;
begin
  -- one at a time, so many questions at once can't slip past the limit
  perform pg_advisory_xact_lock(hashtext('research_ai_use'));
  delete from public.research_ai_use u where u.day < today - 7;
  if coalesce((select sum(u.uses) from public.research_ai_use u where u.day = today), 0) >= everyone
    or coalesce((select u.uses from public.research_ai_use u where u.day = today and u.user_id = member), 0) >= "each" then
    return false;
  end if;
  insert into public.research_ai_use as u (day, user_id, uses) values (today, member, 1)
  on conflict (day, user_id) do update set uses = u.uses + 1;
  return true;
end;
$$;
revoke execute on function public.research_ai_take(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.research_ai_take(uuid, integer, integer) to service_role;
