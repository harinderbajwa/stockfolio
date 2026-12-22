import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { fetchReports, TICKER_RE, TtlCache } from "@/lib/yahoo";

// Days of a company's past earnings reports and the next one, for the "How bumpy is it?" card.

const reports = new TtlCache<{ past: string[]; next: string | null }>(12 * 60 * 60_000);

export async function GET(_req: Request, ctx: RouteContext<"/api/earnings/[symbol]">) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "Sign in to see earnings dates." }, { status: 401 });
  const sym = (await ctx.params).symbol.toUpperCase();
  if (!TICKER_RE.test(sym)) return NextResponse.json({ error: "Unknown ticker." }, { status: 404 });

  let got = reports.get(sym);
  if (!got) {
    try {
      got = await fetchReports(sym);
      reports.set(sym, got);
    } catch {
      got = reports.get(sym, true);
      if (!got) return NextResponse.json({ error: "Could not load earnings dates." }, { status: 502 });
    }
  }
  return NextResponse.json(got, { headers: { "cache-control": "private, no-store" } });
}
