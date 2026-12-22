import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getDaily, NoSuchTicker, snapshotIndex } from "@/lib/prices";
import { TICKER_RE } from "@/lib/yahoo";

// Daily prices. Rows are [date, open, high, low, close, volume]. "index" returns the list
// of main tickers. The company name goes in the x-ticker-name header.
export async function GET(_req: Request, ctx: RouteContext<"/api/prices/[symbol]">) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) {
    return NextResponse.json({ error: "Sign in to see price data." }, { status: 401 });
  }

  const name = (await ctx.params).symbol.toUpperCase();
  if (name === "INDEX") {
    try {
      return new NextResponse(await snapshotIndex(), {
        headers: { "content-type": "application/json", "cache-control": "private, max-age=3600" },
      });
    } catch {
      return NextResponse.json({ error: "No ticker list." }, { status: 500 });
    }
  }
  if (!TICKER_RE.test(name)) return NextResponse.json({ error: "Unknown ticker." }, { status: 404 });

  try {
    const d = await getDaily(name);
    return NextResponse.json(d.rows, {
      headers: { "cache-control": "private, max-age=3600", "x-ticker-name": encodeURIComponent(d.name) },
    });
  } catch (e) {
    return e instanceof NoSuchTicker
      ? NextResponse.json({ error: `No US stock or ETF found for ${name}.` }, { status: 404 })
      : NextResponse.json({ error: `Prices for ${name} are unavailable right now.` }, { status: 502 });
  }
}
