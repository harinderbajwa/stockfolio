-- Stockfolio: a lasting record of who agreed to the "not advice" wording, when, where, and the exact text.
-- The site can add a record but not change or delete one, and a record stays when the account is deleted.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again.

create table if not exists public.agreements (
  id         bigint generated always as identity primary key,
  -- No reference to auth.users on purpose: deleting an account must not delete its record.
  user_id    uuid not null,
  email      text not null,
  full_name  text,
  version    text not null,
  -- The full text as it was when they ticked the box.
  wording    text not null,
  -- Where they ticked it: on the sign-up form, or on the page shown to members who had not agreed yet.
  place      text check (place in ('sign-up', 'member')),
  agreed_at  timestamptz not null,
  unique (user_id, version)
);

-- Read and written only by the server (secret key). No policies, so members can't see it.
alter table public.agreements enable row level security;
revoke all on public.agreements from anon, authenticated, service_role;
grant select, insert on public.agreements to service_role;

-- Anyone who agreed before this file was run: their account already has the version and the time.
insert into public.agreements (user_id, email, full_name, version, wording, place, agreed_at)
select u.id, coalesce(u.email, ''), p.full_name, t ->> 'version',
  'Stockfolio provides general information and education about stocks. It is not a registered investment adviser or broker, and nothing here is a recommendation for you personally. Signals and ranges are often wrong, and you can lose money. You make your own investment decisions.',
  t ->> 'place', (t ->> 'at')::timestamptz
from auth.users u
left join public.profiles p on p.id = u.id
cross join lateral jsonb_array_elements(case when jsonb_typeof(u.raw_app_meta_data -> 'terms') = 'array' then u.raw_app_meta_data -> 'terms' else '[]'::jsonb end) t
where t ->> 'version' = '2026-12-25'
on conflict (user_id, version) do nothing;
