import { NextResponse, type NextRequest } from "next/server";
import { asSpan, type Calendar } from "@/lib/events";
import { loadHoldings } from "@/lib/holdings";
import { createClient } from "@/lib/supabase/server";
import { fetchEconomic, fetchReportsOf, TICKER_RE, TtlCache, type EconDay } from "@/lib/yahoo";

// What happens between two days: /api/events?from=2027-01-01&to=2027-01-31. US economic reports,
// which are the same for everyone, and the earnings reports of the stocks the member owns.

const economic = new TtlCache<EconDay[]>(60 * 60_000, 200);

async function market(from: string, to: string) {
  const key = from + to, hit = economic.get(key);
  if (hit) return hit;
  const got = await fetchEconomic(from, to);
  economic.set(key, got);
  return got;
}

export async function GET(req: NextRequest) {
  const db = await createClient();
  const { data } = await db.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "Sign in to see events." }, { status: 401 });
  const span = asSpan(req.nextUrl.searchParams.get("from"), req.nextUrl.searchParams.get("to"));
  if (!span) return NextResponse.json({ error: "Pick other dates." }, { status: 400 });

  const { holdings, failed } = await loadHoldings(db);
  const symbols = holdings.map((h) => h.s).filter((s) => TICKER_RE.test(s) && !s.endsWith("-USD"));
  const [econ, mine] = await Promise.all([
    market(span.from, span.to).catch(() => null),
    failed ? null : symbols.length ? fetchReportsOf(symbols, span.from, span.to).catch(() => null) : [],
  ]);
  const out: Calendar = { market: econ, mine, owned: holdings.length };
  return NextResponse.json(out, { headers: { "cache-control": "private, no-store" } });
}
