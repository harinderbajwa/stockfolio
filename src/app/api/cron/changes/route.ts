import { NextResponse, type NextRequest } from "next/server";
import { runChanges } from "@/lib/alerts/changes";
import { emailConfigured } from "@/lib/alerts/email";
import { cronAuthorized } from "@/lib/cron";

// The morning email about what changed. Called by Vercel Cron (vercel.json) the morning after each trading day with
// `Authorization: Bearer <CRON_SECRET>`, and once more with ?last=1 for those a source was out of reach for.

export const maxDuration = 300;

async function handle(req: NextRequest) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  if (!emailConfigured()) return NextResponse.json({ error: "Email is not set up: add RESEND_API_KEY and ALERTS_FROM_EMAIL." }, { status: 503 });
  try {
    return NextResponse.json(await runChanges({ last: req.nextUrl.searchParams.get("last") === "1" }));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Change email job failed." }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
