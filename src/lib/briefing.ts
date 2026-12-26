import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getCompanyFigures } from "@/lib/company-rating";
import { getFilings, type Filing } from "@/lib/filings";
import { loadHoldings } from "@/lib/holdings";
import { nyDay } from "@/lib/look-back";
import { newestFigures } from "@/lib/newest-figures";
import { FARTHEST, isUnusual, moveSince, readStock, sinceWhen, type Briefing, type Input, type Stock } from "@/lib/since";
import { fetchCloses, fetchQuotes, fetchReportsOf, TICKER_RE, TtlCache, type Closes } from "@/lib/yahoo";

// Collects what "Since your last visit" needs: prices, earnings, SEC filings and what the member's plans watch.
// The rules for what is worth showing are in since.ts.

const MOST = 60, AT_ONCE = 6, BATCH = 20, DAY = 86_400_000;
const NOT_SET_UP = ["42P01", "PGRST205"];
type Day = { closes: Map<string, Closes>; at: number };
const closes = new TtlCache<Day>(15 * 60_000, 200);
const batches = (list: string[]) => Array.from({ length: Math.ceil(list.length / BATCH) }, (_, i) => list.slice(i * BATCH, i * BATCH + BATCH));

async function pricesOf(symbols: string[]) {
  const failed = new Set<string>(), all = new Map<string, Closes>(), live = new Map<string, { price: number; day: string; open: boolean; fund: boolean }>();
  await Promise.all(batches(symbols).map(async (b) => {
    const key = b.join();
    try {
      const hit = closes.get(key) ?? { closes: await fetchCloses(b), at: Date.now() };
      closes.set(key, hit);
      hit.closes.forEach((c, s) => all.set(s, c));
    } catch { b.forEach((s) => failed.add(s)); }
    // Without a live price the last close still counts.
    for (const q of await fetchQuotes(b).catch(() => [])) if (q.at) live.set(q.s, { price: q.price, day: nyDay(new Date(q.at * 1000)), open: q.open, fund: q.fund });
  }));
  const of = (s: string) => {
    const c = all.get(s);
    if (!c) return null;
    const days = c.days.filter((d) => c.closes.has(d)), list = days.map((d) => c.closes.get(d)!), now = live.get(s);
    if (now && days.length && now.day > days.at(-1)!) { days.push(now.day); list.push(now.price); }
    return days.length ? { days, closes: list } : null;
  };
  return { of, failed, isFund: (s: string) => live.get(s)?.fund ?? false };
}

/**
 * @param opts.days look back this many days instead of to the last visit
 * @param opts.since look back to this moment instead
 * @returns `whole` is false when something could not be loaded that may work on a next try
 */
export async function readBriefing(db: SupabaseClient, userId: string, opts: { now?: Date; days?: number; since?: Date } = {}): Promise<{ briefing: Briefing | null; whole: boolean }> {
  const now = opts.now ?? new Date();
  const [{ holdings, failed }, visits, plans, watches] = await Promise.all([
    loadHoldings(db, userId),
    db.from("member_visits").select("since, seen_at").eq("user_id", userId).maybeSingle(),
    db.from("member_plans").select("symbol, why").eq("user_id", userId).limit(1000),
    db.from("plan_watches").select("symbol, kind, hit_at, hit_text, hit_ref, mailed_at").eq("user_id", userId).gt("hit_at", new Date(now.getTime() - FARTHEST * DAY).toISOString()).limit(1000),
  ]);
  const missing = !!visits.error && NOT_SET_UP.includes(visits.error.code);
  if (failed || (visits.error && !missing)) throw new Error("could not read their stocks");
  for (const r of [plans, watches]) if (r.error && !NOT_SET_UP.includes(r.error.code)) throw r.error;
  const { since, visit } = opts.since ? { since: opts.since, visit: false } : opts.days ? { since: new Date(now.getTime() - opts.days * DAY), visit: false } : sinceWhen(visits.data, now), from = since.getTime() / 1000;

  const worth = new Map(holdings.map((h) => [h.s, (h.shares ?? 0) * (h.paid ?? 0)])), reasons = new Map((plans.data ?? []).map((p) => [p.symbol as string, p.why as string]));
  const every = [...new Set([...worth.keys(), ...reasons.keys()])].filter((s) => TICKER_RE.test(s) && !s.endsWith("-USD"));
  // those with a plan first, then those with the most money in them
  const symbols = every.toSorted((a, b) => Number(reasons.has(b)) - Number(reasons.has(a)) || (worth.get(b) ?? 0) - (worth.get(a) ?? 0)).slice(0, MOST);
  if (!symbols.length) return { briefing: null, whole: true };

  const today = nyDay(now), first = nyDay(since), noCalendar = new Set<string>();
  const [prices, calendar] = await Promise.all([
    pricesOf([...new Set(["SPY", ...symbols])]),
    Promise.all(batches(symbols).map((b) => fetchReportsOf(b, first, nyDay(new Date(now.getTime() + 7 * DAY))).catch(() => { b.forEach((s) => noCalendar.add(s)); return []; }))).then((x) => x.flat()),
  ]);
  const spy = prices.of("SPY"), market = spy && moveSince(spy.days, spy.closes, since), last = spy?.days.at(-1) ?? "";

  const noFilings: string[] = [], filingsFailed: string[] = [], noPrice: string[] = [], read: ReturnType<typeof readStock>[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (next < symbols.length) {
      const s = symbols[next++], reports = calendar.filter((r) => r.s === s);
      let filings: Filing[] = [], sales: number | null = null;
      try {
        const company = await getCompanyFigures(s);
        if (!company) { if (!prices.isFund(s)) noFilings.push(s); }
        else {
          filings = (await getFilings(company.cik)).filings.filter((f) => f.at > from);
          if (filings.some((f) => f.results || f.words.includes("report")) || reports.some((r) => r.actual !== null)) {
            const f = (await newestFigures(s).catch(() => null))?.figures; // only a second line, so nothing is lost without it
            if (f && Date.parse(f.filed) >= Date.parse(first) && f.quarter != null && f.quarterBefore! > 0) sales = f.quarter / f.quarterBefore! - 1;
          }
        }
      } catch { filingsFailed.push(s); }
      let price: Input["price"] = prices.of(s);
      if (!price || (last && price.days.at(-1)! < last)) { price = null; noPrice.push(s); }
      const hits = (watches.data ?? []).filter((w) => w.symbol === s && Date.parse(w.hit_at) > since.getTime()).map((w) => ({ kind: w.kind as string, text: w.hit_text as string, url: String(w.hit_ref ?? "").startsWith("https://www.sec.gov/") ? (w.hit_ref as string) : null, mailed: !!w.mailed_at }));
      read.push(readStock({ s, owned: worth.has(s), why: (reasons.get(s) ?? "").trim(), since, price, spy, hits, reports, filings, sales }));
    }
  }));
  const unread = new Set([...noPrice, ...filingsFailed, ...noCalendar]);
  const gaps = [{ what: "prices", stocks: noPrice }, { what: "SEC filings", stocks: filingsFailed }, { what: "earnings dates", stocks: [...noCalendar] }].filter((g) => g.stocks.length).map((g) => ({ ...g, stocks: g.stocks.sort(), retry: g.what !== "prices" || g.stocks.some((s) => prices.failed.has(s)) }));
  const order = read.sort((a, b) => b.weight - a.weight || a.s.localeCompare(b.s)), plain = (x: (typeof read)[number]): Stock => ({ s: x.s, owned: x.owned, why: x.why, changes: x.changes, move: x.move, routine: x.routine });
  return {
    whole: !prices.failed.size && !filingsFailed.length && !noCalendar.size,
    briefing: {
      since: since.toISOString(), visit, market: market?.move ?? null, wild: !!market && isUnusual(market), missing: missing || undefined,
      changed: order.filter((x) => x.changes.length).map(plain), same: order.filter((x) => !x.changes.length && !x.along && !unread.has(x.s)).map(plain).sort((a, b) => a.s.localeCompare(b.s)),
      along: order.filter((x) => !x.changes.length && x.along).map(plain),
      coming: calendar.filter((r) => r.actual === null && r.day >= today).map((r) => ({ s: r.s, day: r.day })), gaps,
      noFilings: noFilings.sort(), skipped: every.length - symbols.length,
    },
  };
}
