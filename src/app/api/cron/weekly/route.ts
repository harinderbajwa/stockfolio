import { NextResponse, type NextRequest } from "next/server";
import { emailConfigured } from "@/lib/alerts/email";
import { runWeekly } from "@/lib/alerts/weekly";
import { cronAuthorized } from "@/lib/cron";

// The weekly email job. Called by Vercel Cron (vercel.json) on Saturday and Sunday with
// `Authorization: Bearer <CRON_SECRET>`. On other days it does nothing unless called with ?force=1.

export const maxDuration = 60;

async function handle(req: NextRequest) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  if (!emailConfigured()) return NextResponse.json({ error: "Email is not set up: add RESEND_API_KEY and ALERTS_FROM_EMAIL." }, { status: 503 });
  try {
    return NextResponse.json(await runWeekly({ force: req.nextUrl.searchParams.get("force") === "1" }));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Weekly email job failed." }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
