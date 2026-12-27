import { NextResponse } from "next/server";
import { readInsiders } from "@/lib/chart-rules/insiders";
import { getInsiders } from "@/lib/insiders";
import { createClient } from "@/lib/supabase/server";
import { TICKER_RE } from "@/lib/yahoo";

// "Did its managers buy?" for one stock, on /tip and on the Company tab of /charts. `null` when we can't say for this one.

export const maxDuration = 30; // the first look at a company reads each report at the pace the SEC allows

export async function GET(_req: Request, ctx: RouteContext<"/api/insiders/[symbol]">) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "Sign in to see this." }, { status: 401 });
  const sym = (await ctx.params).symbol.toUpperCase();
  if (!TICKER_RE.test(sym)) return NextResponse.json({ error: "Unknown ticker." }, { status: 404 });

  try {
    const found = await getInsiders(sym);
    return NextResponse.json(found && { ...readInsiders(found), url: found.url }, { headers: { "cache-control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not read the reports." }, { status: 502 });
  }
}
