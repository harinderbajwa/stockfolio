import { NextResponse } from "next/server";
import { readTip } from "@/lib/chart-rules/tip";
import { getCompanyRating } from "@/lib/company-rating";
import { nyToday } from "@/lib/events";
import { getDaily, NoSuchTicker } from "@/lib/prices";
import { getQuotes } from "@/lib/quotes";
import { getReports } from "@/lib/reports";
import { getSimilar } from "@/lib/similar";
import { createClient } from "@/lib/supabase/server";
import { TICKER_RE } from "@/lib/yahoo";

// What a tip about one stock left out, for /tip. The price somebody promised stays in the browser: the page works out
// the odds itself from `now`.

/** undefined when it could not be loaded, so that the page can say so. */
const orLost = <T,>(p: Promise<T>) => p.catch(() => undefined);

export async function GET(_req: Request, ctx: RouteContext<"/api/tip/[symbol]">) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "Sign in to check a stock." }, { status: 401 });
  const sym = (await ctx.params).symbol.toUpperCase();
  if (!TICKER_RE.test(sym)) return NextResponse.json({ error: "Unknown ticker." }, { status: 404 });

  try {
    const [daily, quotes, reports, rating, similar] = await Promise.all([getDaily(sym), getQuotes([sym]), orLost(getReports(sym)), orLost(getCompanyRating(sym)), orLost(getSimilar(sym))]);
    const rows = daily.rows.map((r) => ({ t: r[0], c: r[4], v: r[5] })), quote = quotes[0];
    const tip = readTip({ daily: rows, price: quote?.price ?? rows.at(-1)!.c, today: nyToday(), fund: quote?.fund ?? false, reports, rating, similar: similar && similar.all });
    return NextResponse.json({ symbol: sym, name: daily.name, ...tip }, { headers: { "cache-control": "private, no-store" } });
  } catch (e) {
    if (e instanceof NoSuchTicker) return NextResponse.json({ error: "We have no prices for that one. It has to be a stock or fund on a US exchange." }, { status: 404 });
    return NextResponse.json({ error: "Prices could not be loaded just now." }, { status: 502 });
  }
}
