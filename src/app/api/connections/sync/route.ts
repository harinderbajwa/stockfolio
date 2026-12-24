import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { isStale } from "@/lib/brokers/holdings";
import { schwabConfigured, syncSchwab } from "@/lib/brokers/schwab";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 60;

// Charts and Portfolio call this when they open, to update a Schwab connection that is due.
// The Robinhood helper keeps its own time.
export async function POST() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!schwabConfigured()) return NextResponse.json({ updated: false });
  const { data } = await (await createClient()).from("broker_connections").select("every, last_sync_at")
    .eq("method", "schwab").eq("status", "connected").maybeSingle();
  if (!data || !isStale(data)) return NextResponse.json({ updated: false });
  try {
    return NextResponse.json({ updated: await syncSchwab(user.id) });
  } catch {
    return NextResponse.json({ updated: false });
  }
}
