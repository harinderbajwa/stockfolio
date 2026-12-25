// "How often does that happen?": of companies like this one, how many kept their sales growing that fast.
// Counted from annual reports by data-service/rating/odds.py. It is about other companies in the past, so it
// is never worded as the chance of this one, and it says nothing about the share price.
import type { CompanyFigures } from "@/lib/company-rating";

type Group = { /** one for each company and year */ cases: number; companies: number; /** the part that stopped reporting before the time was up */ gone: number; /** how many in 1,000 grew at least 0%, 1%, ... 100% a year */ share: number[] };
export type OddsTable = { /** first and last June 30 that a case starts on */ starts: number[]; growth: number[]; sales: number[]; years: Record<string, Record<string, Group>> };
export type Years = 1 | 2 | 3;
export type Odds = { /** how many in 100 */ in100: number; cases: number; companies: number; gone: number; /** what makes them similar */ like: string };

/** Growth from less than this a year says little, so such companies are not in the count. */
const SMALLEST = 10e6;
/** What the test in data-service/rating/README.md found: made from starts up to 2018, checked on 2019 and later. */
export const ODDS_TEST = "Our counts from before 2019 came within 10 in 100 of what happened after it, on average for companies with like odds.";

/** The two figures we compare by, or null for a company or fund we have no odds for. */
export function comparable(f: CompanyFigures | null | undefined): { growth: number; sales: number } | null {
  if (!f?.usual || f.sales == null || !(f.sales > 0) || !(f.salesBefore != null && f.salesBefore >= SMALLEST)) return null;
  return { growth: f.sales / f.salesBefore - 1, sales: f.sales };
}

const place = (ends: number[], v: number) => ends.filter((e) => e <= v).length;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const money = (v: number) => `$${v / 1e9} billion`;
const between = (ends: number[], at: number, show: (v: number) => string, [under, over]: [string, string]) =>
  at === 0 ? `${under} ${show(ends[0])}` : at === ends.length ? `${over} ${show(ends[at - 1])}` : `${show(ends[at - 1])} to ${show(ends[at])}`;

/** `target` is in percent a year. Null when it is not a number from 0 to 100. */
export function oddsOf(t: OddsTable, own: { growth: number; sales: number }, target: number, years: Years): Odds | null {
  if (!(target >= 0 && target <= 100)) return null;
  const g = place(t.growth, own.growth), s = place(t.sales, own.sales), rows = t.years[years], sized = rows[`${g}${s}`], row = sized ?? rows[g];
  const low = Math.floor(target), a = row.share[low], b = row.share[Math.min(100, low + 1)];
  const grew = g === 0 ? "whose sales had just fallen" : `whose sales had just grown ${between(t.growth, g, pct, ["", "more than"])}`;
  return { in100: (a + (b - a) * (target - low)) / 10, cases: row.cases, companies: row.companies, gone: row.gone, like: `${grew}${sized ? `, with yearly sales of ${between(t.sales, s, money, ["under", "over"])}` : ""}` };
}

export const inWords = (v: number) => (v < 1 ? "Fewer than 1 in 100" : v > 99 ? "Over 99 in 100" : `About ${Math.round(v)} in 100`);

const WORDS: Record<string, Years> = { "1": 1, "2": 2, "3": 3, one: 1, two: 2, three: 3 };
/** The growth that a written reason counts on, such as "sales grow 20% a year for 3 years", or null. */
export function claimIn(why: string): { target: string; years: Years } | null {
  for (const part of why.split(/[.;!?](?=\s|$)|\n/)) {
    const said = part.match(/(\d{1,3}(?:\.\d+)?)\s*(?:%|percent)/i);
    if (!said || !/\b(sales|revenues?)\b|\bgrow/i.test(part) || /\b(profits?|earnings|margins?|dividends?|price)\b/i.test(part) || Number(said[1]) > 100) continue;
    const years = part.match(/\b(\d+|one|two|three|four|five|ten)[\s-]+years?\b/i)?.[1].toLowerCase();
    return { target: said[1], years: years ? WORDS[years] ?? 3 : /\b(next|this) year\b/i.test(part) ? 1 : 3 };
  }
  return null;
}
