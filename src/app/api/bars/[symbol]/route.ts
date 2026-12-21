import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { fetchIntraday, TICKER_RE, TtlCache, type IntradayRow } from "@/lib/yahoo";

// Intraday candles for the time frame ladder (day and short-term roles need 5 minute,
// 15 minute and 1 hour charts). Fetched from Yahoo Finance's chart API on the server and
// cached in memory. Any US stock or ETF works, not only the snapshot tickers. Yahoo is unofficial and unlicensed for redistribution: fine for the
// prototype, to be replaced by a licensed feed before launch.
//
// Rows are [time, open, high, low, close, volume]; time is seconds since 1970 shifted to
// New York local time, so a chart drawn in UTC shows exchange hours. Only closed candles
// are returned.

const TTL: Record<string, number> = { "5m": 5 * 60_000, "15m": 10 * 60_000, "1h": 30 * 60_000 };

type Row = IntradayRow;
const caches = Object.fromEntries(Object.entries(TTL).map(([k, ttl]) => [k, new TtlCache<Row[]>(ttl, 300)]));

export async function GET(req: NextRequest, ctx: RouteContext<"/api/bars/[symbol]">) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) {
    return NextResponse.json({ error: "Sign in to see price data." }, { status: 401 });
  }

  const { symbol } = await ctx.params;
  const sym = symbol.toUpperCase();
  const tf = req.nextUrl.searchParams.get("tf") || "1h";
  if (!TTL[tf]) return NextResponse.json({ error: "Unknown time frame." }, { status: 400 });
  if (!TICKER_RE.test(sym)) return NextResponse.json({ error: `No data for ${sym}.` }, { status: 404 });

  const cache = caches[tf];
  const hit = cache.get(sym);
  if (hit) return json(hit);

  try {
    const rows = await fetchIntraday(sym, tf);
    cache.set(sym, rows);
    return json(rows);
  } catch {
    const stale = cache.get(sym, true);
    if (stale) return json(stale);
    return NextResponse.json({ error: `Intraday data for ${sym} is unavailable right now.` }, { status: 502 });
  }
}

function json(rows: Row[]) {
  return NextResponse.json(rows, { headers: { "cache-control": "private, max-age=300" } });
}
