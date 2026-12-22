import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { fetchEconomic, TtlCache, type EconDay } from "@/lib/yahoo";

// US economic reports of the next seven days, for the "Coming up" card. The same for every stock.

const calendar = new TtlCache<EconDay[]>(3 * 60 * 60_000);

export async function GET() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "Sign in to see coming reports." }, { status: 401 });

  let got = calendar.get("US");
  if (!got) {
    try {
      got = await fetchEconomic();
      calendar.set("US", got);
    } catch {
      got = calendar.get("US", true);
      if (!got) return NextResponse.json({ error: "Could not load coming reports." }, { status: 502 });
    }
  }
  return NextResponse.json(got, { headers: { "cache-control": "private, no-store" } });
}
