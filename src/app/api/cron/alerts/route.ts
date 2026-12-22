import { NextResponse, type NextRequest } from "next/server";
import { emailConfigured } from "@/lib/alerts/email";
import { cronAuthorized } from "@/lib/cron";
import { runAlerts } from "@/lib/alerts/run";

// The alert job. Called on a schedule with `Authorization: Bearer <CRON_SECRET>`:
// by Vercel Cron once a day after the close (vercel.json), and, for intraday roles, every
// five minutes by Supabase pg_cron (supabase/alerts-schedule.sql). Outside market hours
// it does nothing unless called with ?force=1.

export const maxDuration = 60;

async function handle(req: NextRequest) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  if (!emailConfigured()) {
    return NextResponse.json({ error: "Email is not set up: add RESEND_API_KEY and ALERTS_FROM_EMAIL." }, { status: 503 });
  }
  try {
    const report = await runAlerts({ force: req.nextUrl.searchParams.get("force") === "1" });
    return NextResponse.json(report);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Alert job failed." }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
