import { NextResponse } from "next/server";
import { emailConfigured } from "@/lib/alerts/email";
import { createClient } from "@/lib/supabase/server";

// Whether alert emails work on this site, and whether they go out within minutes (`prompt`) or once a day.
export async function GET() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const minutely = await supabase.rpc("alerts_every_minute"); // made by supabase/alerts-schedule.sql; an error means it has not been run
  return NextResponse.json({ email: emailConfigured(), prompt: minutely.data === true }, { headers: { "cache-control": "private, no-store" } });
}
