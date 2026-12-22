import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getIntraday, INTRADAY_CLOSES } from "@/lib/prices";
import { TICKER_RE } from "@/lib/yahoo";

// Intraday candles for the time frame ladder (day and short-term roles need 5 minute,
// 15 minute and 1 hour charts). Fetched from Yahoo Finance's chart API on the server and
// cached in memory. Any US stock or ETF works, not only the snapshot tickers. Yahoo is
// unofficial and unlicensed for redistribution: fine for the prototype, to be replaced by
// a licensed feed before launch.
//
// Rows are [time, open, high, low, close, volume]; time is seconds since 1970 shifted to
// New York local time, so a chart drawn in UTC shows exchange hours. Only closed candles
// are returned.
export async function GET(req: NextRequest, ctx: RouteContext<"/api/bars/[symbol]">) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) {
    return NextResponse.json({ error: "Sign in to see price data." }, { status: 401 });
  }

  const sym = (await ctx.params).symbol.toUpperCase();
  const tf = req.nextUrl.searchParams.get("tf") || "1h";
  if (!Object.hasOwn(INTRADAY_CLOSES, tf)) return NextResponse.json({ error: "Unknown time frame." }, { status: 400 });
  if (!TICKER_RE.test(sym)) return NextResponse.json({ error: `No data for ${sym}.` }, { status: 404 });

  try {
    return NextResponse.json(await getIntraday(sym, tf), { headers: { "cache-control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: `Intraday data for ${sym} is unavailable right now.` }, { status: 502 });
  }
}
