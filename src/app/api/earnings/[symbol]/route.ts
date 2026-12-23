import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getReports } from "@/lib/reports";
import { TICKER_RE } from "@/lib/yahoo";

// Days of a company's past earnings reports and the next one, for the "How bumpy is it?" and "Coming up" cards.

export async function GET(_req: Request, ctx: RouteContext<"/api/earnings/[symbol]">) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "Sign in to see earnings dates." }, { status: 401 });
  const sym = (await ctx.params).symbol.toUpperCase();
  if (!TICKER_RE.test(sym)) return NextResponse.json({ error: "Unknown ticker." }, { status: 404 });

  try {
    return NextResponse.json(await getReports(sym), { headers: { "cache-control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not load earnings dates." }, { status: 502 });
  }
}
