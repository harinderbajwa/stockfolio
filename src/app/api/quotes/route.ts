import { NextResponse, type NextRequest } from "next/server";
import { getQuotes } from "@/lib/quotes";
import { createClient } from "@/lib/supabase/server";
import { TICKER_RE } from "@/lib/yahoo";

// Latest price and previous close, plus any pre-market, after-hours or overnight price while the
// market is closed: /api/quotes?s=AAPL,MSFT (at most 100). Prices come from Yahoo Finance and may
// be delayed.
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) {
    return NextResponse.json({ error: "Sign in to see prices." }, { status: 401 });
  }

  const symbols = [...new Set((req.nextUrl.searchParams.get("s") || "").toUpperCase().split(","))]
    .filter((s) => TICKER_RE.test(s))
    .slice(0, 100);
  return NextResponse.json(await getQuotes(symbols), { headers: { "cache-control": "private, no-store" } });
}
