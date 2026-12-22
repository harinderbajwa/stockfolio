import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { isStale } from "@/lib/brokers/holdings";
import { snaptradeConfigured, syncSnaptrade } from "@/lib/brokers/snaptrade";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 60;

// The chart page calls this when it opens, to update a SnapTrade connection that is due.
// The helper keeps its own time.
export async function POST() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!snaptradeConfigured()) return NextResponse.json({ updated: false });
  const { data } = await (await createClient()).from("broker_connections").select("every, last_sync_at")
    .eq("method", "snaptrade").eq("active", true).eq("status", "connected").maybeSingle();
  if (!data || !isStale(data)) return NextResponse.json({ updated: false });
  try {
    return NextResponse.json({ updated: (await syncSnaptrade(user.id)) === "done" });
  } catch {
    return NextResponse.json({ updated: false });
  }
}
