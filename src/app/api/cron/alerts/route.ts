import { NextResponse, type NextRequest } from "next/server";
import { emailConfigured } from "@/lib/alerts/email";
import { cronAuthorized } from "@/lib/cron";
import { runPriceAlerts } from "@/lib/alerts/prices";
import { runBuyPlans } from "@/lib/alerts/plans";
import { runAlerts } from "@/lib/alerts/run";

// The alert job. Called on a schedule with `Authorization: Bearer <CRON_SECRET>`:
// every minute by Supabase pg_cron (supabase/alerts-schedule.sql), and once a day after the
// close by Vercel Cron (vercel.json) in case that is not set up. Outside market hours it does
// nothing unless called with ?force=1.

export const maxDuration = 60;

async function handle(req: NextRequest) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  if (!emailConfigured()) {
    return NextResponse.json({ error: "Email is not set up: add RESEND_API_KEY and ALERTS_FROM_EMAIL." }, { status: 503 });
  }
  const opts = { force: req.nextUrl.searchParams.get("force") === "1" };
  const failed = (e: unknown) => ({ error: e instanceof Error ? e.message : "Alert job failed." });
  // The prices members picked first, as they are quick. One part failing must not stop the other.
  const prices = await runPriceAlerts(opts).catch(failed);
  const plans = await runBuyPlans(opts).catch(failed);
  const signals = await runAlerts(opts).catch(failed);
  return NextResponse.json({ ...signals, prices, plans }, { status: "error" in signals || "error" in prices || "error" in plans ? 500 : 200 });
}

export const GET = handle;
export const POST = handle;
