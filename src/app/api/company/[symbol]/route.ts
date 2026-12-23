import { NextResponse } from "next/server";
import { getCompanyRating } from "@/lib/company-rating";
import { createClient } from "@/lib/supabase/server";
import { TICKER_RE } from "@/lib/yahoo";

// The company rating of one stock, for the "Company rating" part of /charts. `null` means that we do not follow it.

export async function GET(_req: Request, ctx: RouteContext<"/api/company/[symbol]">) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "Sign in to see the company rating." }, { status: 401 });
  const sym = (await ctx.params).symbol.toUpperCase();
  if (!TICKER_RE.test(sym)) return NextResponse.json({ error: "Unknown ticker." }, { status: 404 });

  try {
    return NextResponse.json(await getCompanyRating(sym), { headers: { "cache-control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not load the company rating." }, { status: 502 });
  }
}
