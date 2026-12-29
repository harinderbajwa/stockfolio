-- Stockfolio: the news worth keeping about each stock, so that "This week" on Charts still knows what came out a
-- few days ago, and which days belong to one story. Yahoo lists only the newest 50 headlines, for the largest
-- companies a few hours. Not every headline is kept: src/lib/chart-rules/stories.js joins repeats into one event
-- and picks a few a day. It is about stocks only, never about who looked at them. Kept for 60 days.
-- Run this in Supabase > SQL Editor (or with `supabase db push`). It is safe to run again.

create table if not exists public.stock_news (
  symbol    text not null check (symbol ~ '^[A-Z][A-Z0-9.-]{0,15}$'),
  url       text not null check (url like 'https://%' and length(url) <= 1000),
  title     text not null check (length(title) <= 400),
  publisher text not null check (length(publisher) <= 120),
  came_out  timestamptz not null,
  -- What it is about (TOPICS in stories.js), and every outlet that had it.
  topic     text,
  outlets   text[] not null,
  -- When the first event of the same story came out. Events with the same time belong together.
  story     timestamptz not null,
  weight    real not null,
  primary key (symbol, url)
);
-- From when until when we have looked at a stock's headlines without a gap.
create table if not exists public.stock_news_seen (
  symbol text primary key,
  since  timestamptz not null,
  until  timestamptz not null
);

-- Only the site itself (secret key) reads and writes them, through the two functions below.
alter table public.stock_news enable row level security;
alter table public.stock_news_seen enable row level security;
revoke all on public.stock_news, public.stock_news_seen from anon, authenticated, service_role;
grant select, insert, update, delete on public.stock_news, public.stock_news_seen to service_role;

create or replace function public.news_of(symbols text[])
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(s.symbol, jsonb_build_object('since', extract(epoch from s.since)::bigint, 'until', extract(epoch from s.until)::bigint, 'events', coalesce((
    select jsonb_agg(jsonb_build_object('title', n.title, 'publisher', n.publisher, 'url', n.url, 'at', extract(epoch from n.came_out)::bigint, 'topic', n.topic, 'outlets', n.outlets, 'story', extract(epoch from n.story)::bigint, 'weight', round(n.weight::numeric, 1)) order by n.came_out)
    from public.stock_news n where n.symbol = s.symbol and n.came_out > now() - interval '60 days'), '[]'::jsonb))), '{}'::jsonb)
  from public.stock_news_seen s where s.symbol = any(symbols);
$$;

-- Puts what is worth keeping now in place of what was kept before: [{ symbol, since, events }].
create or replace function public.news_save(stocks jsonb)
returns int language plpgsql set search_path = '' as $$
declare x jsonb; saved int := 0; n int;
begin
  -- always in the same order, so that two runs at once wait for each other
  for x in select s from jsonb_array_elements(stocks) s order by s->>'symbol' loop
    insert into public.stock_news_seen as old (symbol, since, until) values (x->>'symbol', to_timestamp((x->>'since')::bigint), now())
      on conflict (symbol) do update set until = now(), since = case when excluded.since <= old.until then least(old.since, excluded.since) else excluded.since end;
    delete from public.stock_news where symbol = x->>'symbol';
    insert into public.stock_news (symbol, url, title, publisher, came_out, topic, outlets, story, weight)
      select x->>'symbol', e->>'url', left(e->>'title', 400), left(e->>'publisher', 120), to_timestamp((e->>'at')::bigint), e->>'topic',
        array(select left(o, 120) from jsonb_array_elements_text(e->'outlets') o), to_timestamp((e->>'story')::bigint), (e->>'weight')::real
      from jsonb_array_elements(x->'events') e where length(e->>'url') <= 1000
      on conflict do nothing;
    get diagnostics n = row_count;
    saved := saved + n;
  end loop;
  return saved;
end;
$$;
revoke all on function public.news_of(text[]), public.news_save(jsonb) from public, anon, authenticated;
grant execute on function public.news_of(text[]), public.news_save(jsonb) to service_role;
notify pgrst, 'reload schema';
