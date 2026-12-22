import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { fetchQuotes, TICKER_RE, TtlCache, type Quote } from "@/lib/yahoo";

// Latest price and previous close, plus any pre-market or after-hours price while the market
// is closed: /api/quotes?s=AAPL,MSFT (at most 100).
// Prices come from Yahoo Finance, may be delayed, and are cached for a minute.
const cache = new TtlCache<Quote>(60_000, 3000);

export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) {
    return NextResponse.json({ error: "Sign in to see prices." }, { status: 401 });
  }

  const symbols = [...new Set((req.nextUrl.searchParams.get("s") || "").toUpperCase().split(","))]
    .filter((s) => TICKER_RE.test(s))
    .slice(0, 100);

  const missing = symbols.filter((s) => !cache.get(s));
  for (let i = 0; i < missing.length; i += 20) {
    try {
      for (const q of await fetchQuotes(missing.slice(i, i + 20))) cache.set(q.s, q);
    } catch {
      // keep whatever is cached, even if stale
    }
  }

  const out = symbols.map((s) => cache.get(s, true)).filter((q): q is Quote => !!q);
  return NextResponse.json(out, { headers: { "cache-control": "private, max-age=60" } });
}
