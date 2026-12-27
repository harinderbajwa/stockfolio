import "server-only";
import { groupFor } from "@/lib/chart-rules/group";
import { RESEARCH_VERSION, researchKey, researchOf, type ResearchRecord } from "@/lib/chart-rules/research.js";
import type { CompanyRating } from "@/lib/company-rating";
import { getFilings } from "@/lib/filings";
import { keep, newestFigures } from "@/lib/newest-figures";
import { getDaily } from "@/lib/prices";
import type { createAdminClient } from "@/lib/supabase/admin";
import { fetchIndustry, fetchReportsOf, TtlCache, type Report } from "@/lib/yahoo";

// Research records: what our research says about each stock we follow, with a date, a number and its sources. They are
// made at night by the daily record (src/lib/record.ts), which has the candles anyway. Nothing about any member comes
// in here: a record is the same for everyone. What it holds is in chart-rules/research.js.

type Db = ReturnType<typeof createAdminClient>;
type Bar = { t: string | number; o: number; h: number; l: number; c: number; v: number };
export type NewRecord = { symbol: string; made_on: string; rules: number; key: string; content: ResearchRecord };
export type Last = Map<string, { made_on: string; key: string }>;

const DAY = 86_400_000, WEEK = 7;
const industries = new TtlCache<Awaited<ReturnType<typeof fetchIndustry>>>(24 * 60 * 60_000);
const ago = (day: string, n: number) => new Date(Date.parse(day) - n * DAY).toISOString().slice(0, 10);

/** What a group of stocks needs before their records can be made. Null when records are not set up, or their reports could not be loaded. */
export async function beforeResearch(db: Db, symbols: string[], day: string): Promise<{ last: Last; reports: Map<string, Report> } | null> {
  const { data, error } = await db.rpc("research_last", { symbols });
  if (error) {
    if (/PGRST202|42883/.test(error.code)) return null;
    throw new Error(error.message);
  }
  // the newest one that has a result; after about four months it no longer says what is new
  const told = await fetchReportsOf(symbols, ago(day, 120), day).catch(() => null);
  if (!told) return null;
  return { last: new Map((data as { symbol: string; made_on: string; key: string }[]).map((r) => [r.symbol, r])), reports: new Map(told.filter((r) => r.actual !== null).map((r) => [r.s, r])) };
}

/**
 * The record of one stock, or null when it does not need a new one: once a week, and sooner when something that matters
 * has changed. It throws when a part can't be loaded, because a record can't be corrected afterwards; the next night tries again.
 */
export async function makeResearch(x: {
  symbol: string; name: string; src: Record<string, Bar[]>; market: { t: string; c: number }[]; fund: boolean; rating: CompanyRating | null;
  reports: { past: string[]; next: string | null } | null; before: { last: Last; reports: Map<string, Report> };
}): Promise<NewRecord | null> {
  const { symbol, name, src, market, rating } = x, made_on = String(src["1d"].at(-1)!.t), report = x.before.reports.get(symbol) ?? null, last = x.before.last.get(symbol);
  const key = researchKey({ src, letter: rating?.letter ?? null, report: report?.day ?? null });
  if (last && last.key === key && last.made_on > ago(made_on, WEEK)) return null;

  const [industry, own] = x.fund ? [null, null] : await Promise.all([keep(industries, symbol, () => fetchIndustry(symbol)), newestFigures(symbol)]);
  const fundItself = x.fund || (!industry && !own);
  if (!fundItself && !x.reports) throw new Error("no earnings dates");
  const group = industry && groupFor(industry.sector, industry.industry), rows = group && (await getDaily(group.fund)).rows.filter(([t]) => t <= made_on).map(([t, , , , c]) => ({ t, c }));
  if (rows && rows.at(-1)?.t !== made_on) throw new Error("no prices for its industry");
  const filings = own && (await getFilings(own.cik))?.filings;
  const content = researchOf({ symbol, name, src, market, fundItself, group, fund: rows, cik: own?.cik ?? null, figures: own?.figures ?? null, newer: own?.newer ?? null, report, filings: filings ?? null, rating, reports: fundItself ? null : x.reports });
  return { symbol, made_on, rules: RESEARCH_VERSION, key, content };
}

/** Adds them, each with the stock's next number. */
export async function saveResearch(db: Db, records: NewRecord[]): Promise<number> {
  if (!records.length) return 0;
  const { data, error } = await db.rpc("research_save", { records });
  if (error) throw new Error(error.message);
  return data as number;
}
