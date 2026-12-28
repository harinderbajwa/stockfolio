import "server-only";
import stocks from "../../data/scorecard/stocks.json";
import { readBreadth, type Breadth } from "@/lib/chart-rules/breadth.js";
import { ALL, headline, moves, pickNews, readMarket, readSector, SECTORS, US, WORLD, type Company, type Item, type Markets, type News, type Series } from "@/lib/market";
import { inTurn } from "@/lib/in-turn";
import { fetchEconomic, fetchHeadlines, fetchLargest, fetchNews, fetchTrends, TtlCache } from "@/lib/yahoo";

// Puts "Markets today" together. It is the same for every member, so each server makes it at most
// once a minute, whoever asks. News, companies and reports change more slowly and are kept longer.

const NAMES = new Map((stocks as [string, string][]).map(([s, n]) => [s, n.replace(/ \([^)]*\)$/, "").replace(/,? (Inc\.|plc|Corporation)$/, "")]));
const ABROAD = ["europe", "japan", "hongkong"];
const MIN = 60_000;
const whole = new TtlCache<Markets>(55_000);
const news = new TtlCache<News[]>(15 * MIN), about = new TtlCache<News[]>(15 * MIN), largest = new TtlCache<Company[]>(5 * MIN), reports = new TtlCache<string[]>(60 * MIN);
// How many stocks rose takes 26 requests, so it is counted less often, and rarely once the market has closed.
const counted = new TtlCache<Breadth | null>(5 * MIN), closed = new TtlCache<Breadth | null>(30 * MIN);
let making: Promise<Markets> | null = null;

/** From the cache, else fetched; an old answer if that fails, else null. A failure is not tried again at once. */
async function keep<T>(cache: TtlCache<T>, key: string, get: () => Promise<T>): Promise<T | null> {
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  try {
    const got = await get();
    cache.set(key, got);
    return got;
  } catch {
    const old = cache.get(key, true);
    if (old !== undefined) cache.set(key, old);
    return old ?? null;
  }
}

const bySize = async (list: string) => (await fetchLargest(list)).filter((c) => NAMES.has(c.s) && c.s !== "GOOG").map((c) => ({ ...c, name: NAMES.get(c.s)! }));

/** Midnight in New York on a day, in seconds since 1970. Five hours behind, or four in summer: an hour does not matter here. */
const nyMidnight = (day: string) => Date.parse(day) / 1000 + 5 * 3600;

const count = async (sp: Series) => {
  const all = [...NAMES.keys()], got = await inTurn(all, 20, (part) => fetchTrends(part, "6mo"));
  return readBreadth(got.flatMap((m) => [...m.values()]), sp, all.length);
};

async function make(): Promise<Markets> {
  const symbols = ALL.map((d) => d.sym), half = Math.ceil(symbols.length / 2);
  const [a, b, ...rest] = await Promise.all([
    fetchTrends(symbols.slice(0, half)), fetchTrends(symbols.slice(half)),
    ...symbols.map((s) => keep(news, s, () => fetchHeadlines(s))),
  ]);
  const prices = new Map([...a, ...b]), sp = prices.get("^GSPC");
  // On a local holiday Yahoo repeats the last close as if it were a new day.
  for (const id of ABROAD) {
    const sym = WORLD.find((w) => w.id === id)!.sym, s = prices.get(sym);
    if (s && s.prices.length > 2 && s.prices.at(-1) === s.prices.at(-2)) prices.set(sym, { day: s.days.at(-2)!, days: s.days.slice(0, -1), prices: s.prices.slice(0, -1), open: false });
  }
  if (!sp || SECTORS.some((s) => !prices.has(s.sym))) throw new Error("prices missing");
  const seen = new Set<string>(), all = rest.flatMap((x) => x ?? []).filter((n) => !seen.has(n.title) && !!seen.add(n.title));

  const base = (d: (typeof ALL)[number], s: Series) => ({ id: d.id, name: d.name, aka: d.aka ?? null, day: s.day, open: s.open, move: moves(s, d.id).at(-1)!, level: s.prices.at(-1)! });
  const find = (id: string, s: Series) => {
    // Asian and European days are nearly over when New York starts.
    const from = ABROAD.includes(id) ? Date.parse(s.day) / 1000 : nyMidnight(s.day);
    return pickNews(all, id, moves(s, id).at(-1)!, from, from + 86_400);
  };
  const market = (d: (typeof ALL)[number]): Item[] => {
    const s = prices.get(d.sym);
    if (!s) return [];
    const found = find(d.id, s);
    return [{ ...base(d, s), ...readMarket(d, s, found.length > 0), companies: [], news: found }];
  };
  const linkable = WORLD.flatMap((w) => (prices.has(w.sym) ? [{ id: w.id, s: prices.get(w.sym)! }] : []));

  const [sectors, out, breadth] = await Promise.all([
    Promise.all(SECTORS.map(async (d): Promise<Item> => {
      const s = prices.get(d.sym)!, companies = (await keep(largest, d.screen, () => bySize(d.screen))) ?? [];
      let found = find(d.id, s);
      const { named, ...answer } = readSector(d, s, sp, linkable.filter((l) => d.linked.includes(l.id)), companies, found.length > 0);
      if (named) {
        const own = (await keep(about, named.s, () => fetchNews(named.s, named.name))) ?? [];
        found = own.filter((n) => n.at >= nyMidnight(s.day) - 8 * 3600 && n.at < nyMidnight(s.day) + 86_400).slice(0, 2); // from the close before, when most companies report
      }
      return { ...base(d, s), ...answer, companies: companies.slice(0, 4), news: found };
    })),
    keep(reports, sp.day, async () => (await fetchEconomic(sp.day, sp.day)).flatMap((d) => d.names)),
    keep(sp.open ? counted : closed, sp.day, () => count(sp)),
  ]);
  const us = US.flatMap(market);
  return { day: sp.day, open: sp.open, at: Date.now(), title: headline(us, sectors), items: { us, world: WORLD.flatMap(market), sectors }, reports: out, breadth };
}

/** The latest "Markets today", or an older one when Yahoo cannot be reached. */
export async function getMarkets(): Promise<Markets> {
  const hit = whole.get("all");
  if (hit) return hit;
  making ??= make().then((m) => { whole.set("all", m); return m; }).finally(() => { making = null; });
  try {
    return await making;
  } catch (e) {
    const old = whole.get("all", true);
    if (!old) throw e;
    return old;
  }
}
