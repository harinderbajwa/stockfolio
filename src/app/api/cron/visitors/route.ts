import { NextResponse, type NextRequest } from "next/server";
import { cronAuthorized } from "@/lib/cron";
import { runVisitors } from "@/lib/visitor/run";

// The free Sunday email for visitors. Called by Vercel Cron (vercel.json) on Sunday, Monday and Tuesday with
// `Authorization: Bearer <CRON_SECRET>`; nobody gets the same week twice. On other days it only clears out addresses
// that were never confirmed, unless called with ?force=1.

export const maxDuration = 60;

async function handle(req: NextRequest) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  try {
    return NextResponse.json(await runVisitors({ force: req.nextUrl.searchParams.get("force") === "1" }));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Visitor email job failed." }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
