-- Stockfolio: "Since your last visit" on the Portfolio page.
-- When each member last looked, so the page can show only what changed after it. Coming back within four hours
-- is the same visit, so reloading the page does not make the list disappear.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again.

create table if not exists public.member_visits (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  -- The visit before this one, or null on the first. What changed after it is shown.
  since    timestamptz,
  seen_at  timestamptz not null default now()
);
alter table public.member_visits enable row level security;
drop policy if exists "Members read their own visits" on public.member_visits;
create policy "Members read their own visits" on public.member_visits for select to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.member_visits from anon, authenticated;
grant select on public.member_visits to authenticated;

-- Only this function writes, with the database's clock and only for the member who calls it.
create or replace function public.note_visit()
returns void language sql security definer set search_path = '' as $$
  insert into public.member_visits as v (user_id) select auth.uid() where auth.uid() is not null
  on conflict (user_id) do update
    set since = case when now() - v.seen_at > interval '4 hours' then v.seen_at else v.since end, seen_at = now();
$$;
revoke all on function public.note_visit() from public, anon;
grant execute on function public.note_visit() to authenticated;
