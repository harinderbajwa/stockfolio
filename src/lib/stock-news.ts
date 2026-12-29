import "server-only";
import { remember } from "@/lib/chart-rules/stories";
import { inTurn } from "@/lib/in-turn";
import { FULL, membersStocks } from "@/lib/record";
import { STOCKS } from "@/lib/scorecard";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchCloses, fetchCompanyNews, type Headline } from "@/lib/yahoo";

// The news kept about each stock (migration 20270103000000_stock_news.sql). What is worth keeping, and which days
// belong to one story, is decided in chart-rules/stories.js. A job looks a few times a day, as Yahoo's 50 headlines
// go back only hours for the largest companies, and so does the page when a member opens a stock.

export type Event = Headline & { topic: string | null; outlets: string[]; /** when the first event of its story came out */ story: number; weight: number };
type Kept = { /** looked at without a gap, seconds since 1970 */ since: number; until: number; events: Event[] };
type Db = ReturnType<typeof createAdminClient>;
type News = { items: Headline[]; reach: number | null };
type Day = { t: string; c: number };

const DAYS = 60 * 86_400;
const notSetUp = (code: string) => /PGRST202|42883/.test(code);

/** What is kept, by stock. Null before the migration is run. */
async function keptOf(db: Db, symbols: string[]): Promise<Record<string, Kept> | null> {
  const { data, error } = await db.rpc("news_of", { symbols });
  if (!error) return data as Record<string, Kept>;
  if (notSetUp(error.code)) return null;
  throw new Error(error.message);
}
const saveAll = async (db: Db, stocks: { symbol: string; since: number; events: Event[] }[]) => {
  const { data, error } = stocks.length ? await db.rpc("news_save", { stocks }) : { data: 0, error: null };
  if (error) throw new Error(error.message);
  return data as number;
};
const now = () => Math.floor(Date.now() / 1000);
/** Looked at without a gap since when, counting what we just got. */
const since = (kept: Kept | undefined, news: News) => { const reach = news.reach ?? now(); return kept && reach <= kept.until ? Math.min(kept.since, reach) : reach; };
const merge = (kept: Kept | undefined, news: News, daily: Day[], name: string) => (remember(kept?.events ?? [], news.items, daily, name) as Event[]).filter((e) => e.at > now() - DAYS);

/**
 * The events of one stock: what was kept and what is new. `save` keeps them for next time; run it after answering.
 * Without the table, or when it can't be reached, only what Yahoo has now.
 */
export async function newsOf(symbol: string, name: string, daily: Day[], news: News | null): Promise<{ events: Event[]; seen: number | null; save: (() => Promise<unknown>) | null }> {
  const db = createAdminClient(), all = await keptOf(db, [symbol]).catch(() => null), kept = all?.[symbol];
  if (!news) return { events: kept?.events ?? [], seen: kept?.since ?? null, save: null };
  const events = merge(kept, news, daily, name), from = since(kept, news);
  return { events, seen: from, save: all && (() => saveAll(db, [{ symbol, since: from, events }])) };
}

/** Looks at the news of every stock we follow. It stops by itself after `seconds`. */
export async function runNews(seconds = 200): Promise<{ stocks: number; kept: number; missed: number; note: string }> {
  const until = Date.now() + seconds * 1000, db = createAdminClient();
  if (!(await keptOf(db, []))) throw new Error("Not set up yet. Run supabase/migrations/20270103000000_stock_news.sql in Supabase.");
  const room = await db.rpc("record_room");
  if (!room.error && room.data > FULL) return { stocks: 0, kept: 0, missed: 0, note: "Nothing was saved: the database is almost full." };
  const names = new Map(STOCKS), symbols = [...new Set([...names.keys(), ...(await membersStocks(db))])];
  // members' own stocks first: the job may run out of time, and another order each hour gives all others their turn
  const turn = new Date().getUTCHours() * 25, order = [...symbols.slice(names.size), ...symbols.slice(turn % names.size, names.size), ...symbols.slice(0, turn % names.size)];
  let stocks = 0, kept = 0, missed = 0, note = "";
  for (let at = 0; at < order.length && !note; at += 20) {
    if (Date.now() > until) { note = "Out of time. The next run goes on."; break; }
    const part = order.slice(at, at + 20), [before, closes] = await Promise.all([keptOf(db, part), fetchCloses(part).catch(() => null)]);
    if (!closes) { missed += part.length; continue; }
    const out: Parameters<typeof saveAll>[1] = [];
    let refused = 0;
    await inTurn(part, 5, async (few) => {
      for (const s of few) {
        const c = closes.get(s), daily = c?.days.flatMap((t) => (c.closes.has(t) ? [{ t, c: c.closes.get(t)! }] : [])) ?? [];
        const news = daily.length > 1 ? await fetchCompanyNews(s, names.get(s) ?? "").catch(() => { refused++; return null; }) : null;
        if (news?.items.length) out.push({ symbol: s, since: since(before?.[s], news), events: merge(before?.[s], news, daily, news.name) });
      }
    });
    kept += await saveAll(db, out);
    stocks += out.length; missed += refused;
    if (refused > 10) note = "Yahoo stopped answering. The next run goes on.";
  }
  return { stocks, kept, missed, note: note || `Looked at ${stocks} stocks and keep ${kept} events.` };
}
