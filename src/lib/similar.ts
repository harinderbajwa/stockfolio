import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ALIKE, average, COMPARED, examples, followed, found, likeness, priceFacts, readCase, shapeOf, tenth } from "@/lib/chart-rules/similar.js";
import { getCompanyFigures, getCompanyRating } from "@/lib/company-rating";
import { getDaily } from "@/lib/prices";
import { fetchDays, TtlCache } from "@/lib/yahoo";

// "Similar past situations" on Charts: the past cases that looked most like this company does today, what became of all
// of them, and one example from each year. The same for every member. The cases come from data/past-cases.json, which
// holds no prices, only bands, because the repository is public; the prices of the examples are read when somebody looks.

type Ending = [what: "bankrupt" | "bought" | "left" | "silent", day: string];
type PastFile = {
  limits: Record<"year" | "quarter" | "swing", number[]>;
  /** limits between the bands of the next year's move, in percent */ moves: number[];
  /** the S&P 500 from each June 30, in percent */ market: Record<string, { next: number }>;
  /** from the SEC, for companies that Yahoo no longer knows: by year and company, the ticker then, the past year and three months against the S&P 500, the usual day, and the moves over the next year and three months */
  gone: Record<string, Record<string, [ticker: string, past: number | null, quarter: number | null, swing: number | null, next: number | null, short: number | null]>>;
  companies: Record<string, [names: [string, string | null][], ticker: string | null, endings: Ending[]]>;
  cases: (number | string | null)[][];
};
/** The figures that are compared. `past` and `quarter` are measured against the S&P 500. */
export type Look = { business: number | null; /** in millions of dollars a year */ size: number | null; /** tenth, 9 is cheapest */ tag: number | null; past: number | null; quarter: number | null; swing: number | null };
export type Match = {
  year: number; name: string; /** when it has another one now */ nameNow: string | null; /** its ticker, today or when it was last traded */ symbol: string; /** it can be opened on Charts */ live: boolean; /** how the company ended since, and when */ ended: Ending | null; report: string; look: Look; alike: string[];
  /** from 0 to 100 */ like: number;
  /** the band its price moved in over the next year, in percent; null at an open end */ band: [number | null, number | null] | null; market: number;
  /** null when its price could not be read just now */ after: { quarter: number; year: number; marketQuarter: number; marketYear: number } | null;
};
export type Similar = {
  now: Look; compared: string[]; /** what followed for all matches */ all: NonNullable<ReturnType<typeof followed>>;
  /** all past cases with a price, for comparison */ base: { cases: number; against: number };
  /** how many were gone within a year, with or without a price */ soon: number; from: number; to: number; matches: Match[];
};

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

async function matchOf(f: PastFile, picked: PastFile["cases"][number], like: number, now: Look, market: Prices): Promise<Match> {
  const c = readCase(picked), year = Number(c.year), day = `${year}-06-30`, end = `${year + 1}-06-30`, [names, symbol, endings] = f.companies[String(c.company)], sec = f.gone[year]?.[String(c.company)];
  const p = sec || !symbol ? { days: [], closes: [] } : await pricesOf(symbol, `${year - 1}-06-01`, `${year + 1}-07-03`).catch(() => ({ days: [], closes: [] }));
  const move = (q: Prices, to: string) => { const a = rowOf(q, day), b = rowOf(q, to); return a < 0 || b < 0 ? NaN : q.closes[b] / q.closes[a] - 1; };
  const own = priceFacts(p.closes, rowOf(p, day)), spy = priceFacts(market.closes, rowOf(market, day)), shape = shapeOf(picked);
  const after = { quarter: sec ? sec[5] ?? NaN : move(p, `${year}-09-30`), year: sec ? sec[4] ?? NaN : move(p, end), marketQuarter: move(market, `${year}-09-30`), marketYear: move(market, end) };
  const then = tidy(names.find(([, until]) => !until || until > day)![0]), today = tidy(names.at(-1)![0]), accession = String(c.report);
  const look: Look = { business: average(shape.business), size: shape.sales, tag: shape.tag, past: sec ? sec[1] : own && spy ? own.past - spy.past : null, quarter: sec ? sec[2] : own && spy ? own.quarter - spy.quarter : null, swing: sec ? sec[3] : own ? own.swing : null };
  const alike = (Object.keys(ALIKE) as (keyof typeof ALIKE)[]).filter((k) => now[k] !== null && look[k] !== null && ALIKE[k](now[k], look[k])), b = c.next as number | null;
  return {
    year, name: then, nameNow: plain(then) === plain(today) ? null : today, symbol: symbol ?? sec?.[0] ?? "", live: !!symbol, ended: endings.find(([, d]) => d > day) ?? null,
    report: `https://www.sec.gov/Archives/edgar/data/${c.company}/${accession.replaceAll("-", "")}/${accession}-index.htm`,
    look, alike, like, band: b === null ? null : [f.moves[b - 1] ?? null, f.moves[b] ?? null], market: f.market[year].next,
    after: Object.values(after).some(Number.isNaN) ? null : after,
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
  const matches = found(shape, f.cases, Number(rating.cik)), endings = (c: PastFile["cases"][number]) => f.companies[String(c[0])][2];
  const all = followed(matches, f.moves, (c) => endings(c).find(([, day]) => day > `${c[1]}-06-30`)?.[0] ?? null, f.market);
  const every = followed(f.cases, f.moves, () => null, f.market);
  if (!all || !every) return null;
  // An example whose price can no longer be read stays, with the band we stored. Taking the next company instead would favor survivors.
  const history = await pricesOf("SPY", "2011-06-01", new Date(Date.now() - 86_400_000).toISOString().slice(0, 10));
  const shown = await Promise.all(examples(matches, likeness(shape, f.cases)).map(({ c, like }: { c: PastFile["cases"][number]; like: number }) => matchOf(f, c, like, look, history)));
  if (!shown.length) return null;
  const answer: Similar = {
    now: look, compared: COMPARED.map((c) => c.id).filter((id) => look[id as keyof Look] !== null), all, base: { cases: every.priced, against: every.against },
    soon: matches.filter((c) => endings(c).some(([, day]) => day > `${c[1]}-06-30` && day <= `${Number(c[1]) + 1}-06-30`)).length,
    from: Math.min(...matches.map((c) => Number(c[1]))), to: Math.max(...matches.map((c) => Number(c[1]))), matches: shown.sort((a, b) => a.year - b.year),
  };
  answers.set(symbol, answer);
  return answer;
}
