import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { readSwitchedOn } from "@/lib/brokers/csv";
import { nyDay } from "@/lib/look-back";
import { moments, type Side } from "@/lib/moments";
import { getPast } from "@/lib/prices";
import { choices, type Choice } from "@/lib/replay";
import { Prices } from "@/lib/results";
import { createClient } from "@/lib/supabase/server";
import { fetchReportsOf, TtlCache, type Report } from "@/lib/yahoo";

// What was known at the moments they bought and sold, counted, for "Your decisions" on the Portfolio page.

export const maxDuration = 60;
const AT_ONCE = 8, ENOUGH = 30_000, STOCKS = 20, DAY = 86_400_000;
/** The calendar gives at most 365 days at a time, and answers with two days more than asked for. */
const SPAN = 360;

export type MomentsAnswer = { sides: Side[]; /** Stocks whose prices could not be loaded this time. */ unread: number; /** The earnings calendar could not be loaded. */ noReports?: boolean };

const calendar = new TtlCache<Report[]>(24 * 60 * 60_000, 300);
const later = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);

/** Runs some at a time, and gives up on the rest when it takes too long. Null for what failed. */
async function each<A, B>(list: A[], began: number, run: (a: A) => Promise<B>): Promise<(B | null)[]> {
  const out: (B | null)[] = list.map(() => null);
  let next = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (next < list.length && Date.now() - began < ENOUGH) { const i = next++; out[i] = await run(list[i]).catch(() => null); }
  }));
  return out;
}

/** Days of earnings reports from a year before the first choice, or null when any part is missing. */
async function reportDays(list: Choice[], began: number): Promise<Map<string, string[]> | null> {
  const symbols = [...new Set(list.map((c) => c.s))].sort(), days = list.map((c) => c.day).sort(), end = later(days.at(-1)!, 8), parts: [string[], string, string][] = [];
  for (let i = 0; i < symbols.length; i += STOCKS)
    for (let from = later(days[0], -366); from <= end; from = later(from, SPAN + 1)) parts.push([symbols.slice(i, i + STOCKS), from, later(from, SPAN)]);
  const got = await each(parts, began, async ([s, from, to]) => {
    const key = `${from} ${s.join()}`, hit = calendar.get(key) ?? (await fetchReportsOf(s, from, to));
    calendar.set(key, hit);
    return hit;
  });
  if (got.includes(null)) return null;
  const by = new Map<string, string[]>();
  for (const r of got.flatMap((x) => x!)) by.set(r.s, [...(by.get(r.s) ?? []), r.day]);
  return by;
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const answer = (a: MomentsAnswer) => NextResponse.json(a, { headers: { "cache-control": "private, no-store" } });
  try {
    const db = await createClient(), began = Date.now();
    const [uploaded, noted] = await Promise.all([
      readSwitchedOn(user.id, db),
      db.from("plan_log").select("symbol, at, text, price").eq("kind", "decision").in("text", ["Buy it", "Buy more", "Sell some", "Sell all"]).order("at", { ascending: false }).limit(1000),
    ]);
    if (noted.error && !["42P01", "PGRST205"].includes(noted.error.code)) throw noted.error;
    const by = new Map<string, Choice>(), add = (c: Choice) => by.set(`${c.s} ${c.day} ${c.kind}`, c);
    for (const n of noted.data ?? []) add({ s: n.symbol, day: nyDay(n.at), kind: n.text.startsWith("Buy") ? "buy" : "sell", price: n.price == null ? null : Number(n.price), noted: true });
    for (const c of choices(uploaded)) add({ ...c, noted: by.has(`${c.s} ${c.day} ${c.kind}`) }); // the same trade once, as it was made
    const list = [...by.values()];
    if (!list.length) return answer({ sides: [], unread: 0 });

    const symbols = [...new Set(list.map((c) => c.s))], spy = await getPast("SPY");
    if (!spy) throw new Error("no S&P 500 prices");
    const failed = new Set(symbols), pasts = new Map<string, Prices | null>();
    const [reports] = await Promise.all([
      reportDays(list, began),
      each(symbols, began, async (s) => { const p = await getPast(s); failed.delete(s); pasts.set(s, p && new Prices(p)); }),
    ]);
    return answer({ sides: moments(list, pasts, new Prices(spy), reports), unread: failed.size, noReports: !reports });
  } catch {
    return NextResponse.json({ error: "Could not count your trades." }, { status: 502 });
  }
}
