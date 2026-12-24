import { NextResponse } from "next/server";
import { getMarkets } from "@/lib/market-data";
import { createClient } from "@/lib/supabase/server";

// How the main markets and the parts of the US market moved today, and why, for the top of /charts.

export async function GET() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "Sign in to see the markets." }, { status: 401 });
  try {
    return NextResponse.json(await getMarkets(), { headers: { "cache-control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not load the markets." }, { status: 502 });
  }
}
