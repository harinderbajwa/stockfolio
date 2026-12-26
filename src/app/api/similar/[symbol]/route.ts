import { NextResponse } from "next/server";
import { getSimilar } from "@/lib/similar";
import { createClient } from "@/lib/supabase/server";
import { TICKER_RE } from "@/lib/yahoo";

// "Similar past situations" on /charts. `null` means that we do not compare this one.

export async function GET(_req: Request, ctx: RouteContext<"/api/similar/[symbol]">) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "Sign in to see this." }, { status: 401 });
  const sym = (await ctx.params).symbol.toUpperCase();
  if (!TICKER_RE.test(sym)) return NextResponse.json({ error: "Unknown ticker." }, { status: 404 });

  try {
    return NextResponse.json(await getSimilar(sym), { headers: { "cache-control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not load past situations." }, { status: 502 });
  }
}
