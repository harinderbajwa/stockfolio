import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ALIKE, average, closest, COMPARED, priceFacts, readCase, sameBusiness, shapeOf, tenth } from "@/lib/chart-rules/similar.js";
import { getCompanyFigures, getCompanyRating } from "@/lib/company-rating";
import { getDaily } from "@/lib/prices";
import { fetchDays, TtlCache } from "@/lib/yahoo";

// "Similar past situations" on Charts: the company of each past year that looked most like this one does today, and
// what its price did next. The same for every member. The cases come from data/past-cases.json, which holds no prices,
// because the repository is public; the prices of the cases on screen are read when somebody looks.

type Ending = [what: "bankrupt" | "bought" | "left" | "silent", day: string];
type PastFile = {
  limits: Record<"year" | "quarter" | "swing", number[]>;
  companies: Record<string, [names: [string, string | null][], ticker: string | null, endings: Ending[]]>;
  cases: (number | string | null)[][];
};
/** The figures that are compared. `past` and `quarter` are measured against the S&P 500. */
export type Look = { business: number | null; /** in millions of dollars a year */ size: number | null; /** tenth, 9 is cheapest */ tag: number | null; past: number; quarter: number; swing: number };
export type Match = {
  year: number; name: string; /** when it has another one now */ nameNow: string | null; symbol: string; report: string; look: Look; alike: string[];
  /** what came after June 30: the stock and the S&P 500, after three months and after a year */ after: { quarter: number; year: number; marketQuarter: number; marketYear: number };
};
export type Similar = { now: Look; compared: string[]; matches: Match[]; /** the companies with the most similar business, and what became of them within a year */ nearby: { count: number } & Record<Ending[0], number> };

const EACH = 20; // similar businesses looked at per year
const PAUSE = 7 * 86_400_000; // a stock that did not trade for this long before a day has no price for it
let file: Promise<PastFile> | null = null;
const load = () => (file ??= readFile(path.join(process.cwd(), "data", "past-cases.json"), "utf8").then((t) => JSON.parse(t) as PastFile).catch((e) => { file = null; throw e; }));

type Prices = { days: string[]; closes: number[] };
const kept = new TtlCache<Prices>(7 * 86_400_000, 1500), answers = new TtlCache<Similar | null>(60 * 60_000, 300);
async function pricesOf(symbol: string, from: string, to: string): Promise<Prices> {
  const key = `${symbol} ${from}`, hit = kept.get(key);
  if (hit) return hit;
  const rows = await fetchDays(symbol, from, to), got = { days: rows.map((r) => r[0]), closes: rows.map((r) => r[4]) };
  kept.set(key, got);
  return got;
}
/** The row of a day, or of the last trading day before it. */
function rowOf(p: Prices, day: string): number {
  const i = p.days.findLastIndex((d) => d <= day);
  return i >= 0 && Date.parse(day) - Date.parse(p.days[i]) <= PAUSE ? i : -1;
}

/** "LINCOLN ELECTRIC HOLDINGS INC" as people write it. Short words without a vowel stay as they are: "CVR", "PNC". */
export const tidy = (name: string) => {
  const s = name.replace(/\s*[/\\].*$/, "").trim();
  if ((s.match(/[a-z]/g)?.length ?? 0) > 4) return s;
  return s.toLowerCase().replace(/[a-z][a-z'’]*/g, (w, at: number) => (["of", "and", "the", "for"].includes(w) && at ? w : w.length > 1 && w.length < 5 && !/[aeiouy]/.test(w) && !["ltd", "corp", "mr", "st"].includes(w) || ["ii", "iii", "usa", "us", "llc", "lp", "plc", "nv", "sa"].includes(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).replace(/[ .]Com\b/, ".com");
};

/** The same name written another way: "MAXIMUS INC" and "Maximus, Inc." */
const plain = (name: string) => name.toLowerCase().replace(/['’.,]/g, "").replace(/\b(inc|corp|corporation|company|co|ltd|plc|group|the|de)\b|[^a-z0-9]/g, "");

async function matchOf(f: PastFile, found: PastFile["cases"][number], now: Look, market: Prices): Promise<Match | null> {
  const c = readCase(found), year = Number(c.year), day = `${year}-06-30`, end = `${year + 1}-06-30`, [names, symbol] = f.companies[String(c.company)];
  const p = await pricesOf(symbol!, `${year - 1}-06-01`, `${year + 1}-07-03`).catch(() => null);
  if (!p) return null;
  const move = (q: Prices, to: string) => { const a = rowOf(q, day), b = rowOf(q, to); return a < 0 || b < 0 ? NaN : q.closes[b] / q.closes[a] - 1; };
  const own = priceFacts(p.closes, rowOf(p, day)), spy = priceFacts(market.closes, rowOf(market, day)), shape = shapeOf(found);
  const after = { quarter: move(p, `${year}-09-30`), year: move(p, end), marketQuarter: move(market, `${year}-09-30`), marketYear: move(market, end) };
  if (!own || !spy || Object.values(after).some(Number.isNaN)) return null;
  const then = tidy(names.find(([, until]) => !until || until > day)![0]), today = tidy(names.at(-1)![0]), accession = String(c.report);
  const look: Look = { business: average(shape.business), size: shape.sales, tag: shape.tag, past: own.past - spy.past, quarter: own.quarter - spy.quarter, swing: own.swing };
  const alike = (Object.keys(ALIKE) as (keyof typeof ALIKE)[]).filter((k) => now[k] !== null && look[k] !== null && ALIKE[k](now[k], look[k]));
  return {
    year, name: then, nameNow: plain(then) === plain(today) ? null : today, symbol: symbol!,
    report: `https://www.sec.gov/Archives/edgar/data/${c.company}/${accession.replaceAll("-", "")}/${accession}-index.htm`,
    look, alike, after,
  };
}

/** Null when we do not compare this one: a fund, a bank, or a stock with less than a year of prices or too few figures. */
export async function getSimilar(symbol: string): Promise<Similar | null> {
  const hit = answers.get(symbol);
  if (hit !== undefined) return hit;
  const [rating, figures] = await Promise.all([getCompanyRating(symbol), getCompanyFigures(symbol)]);
  if (!rating?.letter || rating.kind !== "standard" || !rating.factors) return null;
  const [f, daily, spy] = await Promise.all([load(), getDaily(symbol), getDaily("SPY")]);
  const last = (rows: typeof daily.rows) => priceFacts(rows.map((r) => r[4]), rows.length - 1), own = last(daily.rows), market = last(spy.rows);
  if (!own || !market) return null;

  const score = (name: string) => rating.factors!.find((x) => x.name === name)?.score ?? null, tag = score("Valuation"), sales = figures?.figures?.sales ?? null;
  const look: Look = { business: null, size: sales && sales / 1e6, tag: tag === null ? null : Math.min(9, Math.floor(tag / 10)), past: own.past - market.past, quarter: own.quarter - market.quarter, swing: own.swing };
  const shape = {
    business: ["Growth", "Profitability", "Strength", "Quality"].map(score), sales: look.size, tag: look.tag,
    past: tenth(look.past, f.limits.year), quarter: tenth(look.quarter, f.limits.quarter), swing: tenth(look.swing, f.limits.swing),
  };
  look.business = average(shape.business);
  const not = new Set([Number(rating.cik)]), history = pricesOf("SPY", "2011-06-01", new Date(Date.now() - 86_400_000).toISOString().slice(0, 10));
  const matches = new Map<number, Match>();
  let compared: string[] = [];
  // Yahoo may have dropped a stock since the file was made: then the next closest one of that year takes its place.
  for (let round = 0; round < 3; round++) {
    const found = closest(shape, f.cases, { not });
    if (!found?.length) break;
    compared = COMPARED.map((c) => c.id).filter((id) => look[id as keyof Look] !== null);
    matches.clear();
    const got = await Promise.all(found.map(async (m) => matchOf(f, m, look, await history)));
    let missing = 0;
    got.forEach((m, i) => { if (m) matches.set(m.year, m); else { missing++; not.add(Number(readCase(found[i]).company)); } });
    if (!missing) break;
  }
  if (!matches.size) return null;
  const nearby = { count: 0, bankrupt: 0, bought: 0, left: 0, silent: 0 };
  for (const c of sameBusiness(shape, f.cases, EACH, new Set([Number(rating.cik)]))) {
    const { company, year } = readCase(c), end = f.companies[String(company)][2].find(([, day]) => day > `${year}-06-30` && day <= `${Number(year) + 1}-06-30`);
    nearby.count++;
    if (end) nearby[end[0]]++;
  }
  const answer = { now: look, compared, matches: [...matches.values()].sort((a, b) => a.year - b.year), nearby };
  answers.set(symbol, answer);
  return answer;
}
