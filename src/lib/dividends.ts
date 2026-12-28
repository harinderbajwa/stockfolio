import "server-only";
import { unstable_cache } from "next/cache";
import stocks from "../../data/scorecard/stocks.json";
import { readPay, signsOf, type Payer, type Peer } from "@/lib/chart-rules/dividend.js";
import { getCompanyFigures, getCompanyRating } from "@/lib/company-rating";
import { nyToday } from "@/lib/events";
import { about, getRides } from "@/lib/find";
import { inTurn } from "@/lib/in-turn";
import { fetchChart } from "@/lib/yahoo";

// What stocks pay, with the warning signs of chart-rules/dividend.js. The same for everyone: nothing about a member is read.

const STOCKS = stocks as [string, string][];
const PART = 8, TOO_OLD = 120; // stocks loaded together, and days after which a company's figures are too old, as for its letter

const KINDS: Record<string, string> = { bank: "Banks", insurer: "Insurers", reit: "Property" };

type Paid = { s: string; name: string; price: number; paid: [string, number][] };
async function load(s: string): Promise<Paid | null> {
  const got = await fetchChart(s, "5y", "1mo", "div").catch((e) => { if (/upstream 404|no data/.test(String(e))) return null; throw e; });
  const events = (got?.events as { dividends?: Record<string, { date: number; amount: number }> } | undefined)?.dividends ?? {}, price = got?.meta.regularMarketPrice;
  if (!got || !price) return null;
  const day = (t: number) => new Date(t * 1000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  return { s, name: got.meta.longName ?? got.meta.shortName ?? s, price, paid: Object.values(events).filter((x) => x.amount > 0).map((x): [string, number] => [day(x.date), x.amount]).sort((a, b) => (a[0] < b[0] ? -1 : 1)) };
}
/** Payments change a few times a year, so half a day old is new enough. Shared by the whole site. */
const paidBy = (part: string[]) => unstable_cache(() => Promise.all(part.map(load)), ["dividends", part.join()], { revalidate: 12 * 3600 })();

async function payer(x: Paid, today: string): Promise<Payer | null> {
  const pay = readPay(x.paid, today);
  if (!pay) return null;
  const [rating, company] = await Promise.all([getCompanyRating(x.s).catch(() => null), getCompanyFigures(x.s).catch(() => null)]);
  const fresh = rating && (Date.parse(today) - Date.parse(rating.asOf)) / 864e5 <= TOO_OLD, f = fresh ? company?.figures ?? null : null;
  // free cash is kept as a part of the profit, and has no meaning beside a loss
  const part = rating?.factors?.flatMap((y) => y.ratios).find((r) => r.name === "free cash flow / profit")?.value ?? null;
  const usual = rating?.kind === "standard", { yes, unknown } = signsOf(pay, { price: x.price, shares: f?.shares ?? null, profit: f?.profit ?? null, free: f?.profit && f.profit > 0 && part !== null ? part * f.profit : null });
  return { s: x.s, name: x.name, pay, price: x.price, usual, signs: usual ? yes.map((y) => y.id) : [], unknown: usual ? unknown.map((y) => y.id) : [] };
}

/** What these stocks and funds pay. Those that pay nothing are left out; `failed` could not be loaded. */
export async function getPayers(symbols: string[]): Promise<{ payers: Payer[]; failed: string[] }> {
  const today = nyToday(), failed: string[] = [];
  const got = (await inTurn(symbols, PART, (part) => paidBy(part)).catch(async () => {
    // one that cannot be loaded must not take the others with it
    return inTurn(symbols, 1, (part) => paidBy(part).catch(() => { failed.push(...part); return []; }));
  })).flat();
  return { payers: (await Promise.all(got.flatMap((x) => (x ? [payer(x, today)] : [])))).filter((x) => x !== null), failed };
}

/** The dividend payers among the stocks of the scorecard, in the order of the alphabet, with what it takes to find those alike. */
export async function getDividendList() {
  const names = new Map(STOCKS), [{ payers, failed }, rides] = await Promise.all([getPayers(STOCKS.map(([s]) => s)), getRides().catch((): Record<string, number> => ({}))]);
  const full: Peer[] = await Promise.all(payers.map(async (x) => {
    const rating = await getCompanyRating(x.s).catch(() => null), industry = rating?.industry;
    return { ...x, name: names.get(x.s) ?? x.name, about: KINDS[rating?.kind ?? ""] ?? (industry ? about(industry.replace(/, (larger|smaller) half$/, "")) : ""), ride: rides[x.s] ?? null };
  }));
  return { payers: full.sort((a, b) => a.name.localeCompare(b.name, "en")), of: STOCKS.length, failed: failed.length };
}
