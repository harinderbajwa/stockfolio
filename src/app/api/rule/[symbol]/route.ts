import { NextResponse } from "next/server";
import { BEFORE, SPANS, withDividends } from "@/lib/chart-rules/rule";
import { getDaily, getPast, NoSuchTicker } from "@/lib/prices";
import { createClient } from "@/lib/supabase/server";
import { TICKER_RE } from "@/lib/yahoo";

// The prices behind "Test a rule" for one stock. The page runs the rule itself, so the rule never leaves the browser.

const MARKET = "SPY"; // a fund that holds the S&P 500
const MOST = Math.max(...SPANS.map((s) => s.days)) + BEFORE + 5;

export async function GET(_req: Request, ctx: RouteContext<"/api/rule/[symbol]">) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "Sign in to test a rule." }, { status: 401 });
  const sym = (await ctx.params).symbol.toUpperCase();
  if (!TICKER_RE.test(sym)) return NextResponse.json({ error: "Unknown ticker." }, { status: 404 });

  try {
    const [{ name }, past, market] = await Promise.all([getDaily(sym), getPast(sym), getPast(MARKET)]);
    if (!past) throw new NoSuchTicker(sym);
    if (!market) throw new Error("no market");
    const all = withDividends(past), index = withDividends(market), growth = new Map(index.days.map((d, i) => [d, index.growth[i]]));
    const cut = <T,>(list: T[]) => list.slice(-MOST);
    return NextResponse.json({ symbol: sym, name, days: cut(all.days), closes: cut(all.closes), growth: cut(all.growth), market: cut(all.days).map((d) => growth.get(d) ?? null) },
      { headers: { "cache-control": "private, no-store" } });
  } catch (e) {
    if (e instanceof NoSuchTicker) return NextResponse.json({ error: "We have no prices for that one. It has to be a stock or fund on a US exchange." }, { status: 404 });
    return NextResponse.json({ error: "Prices could not be loaded just now." }, { status: 502 });
  }
}
