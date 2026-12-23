import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron";
import { runScorecard } from "@/lib/scorecard";

export const maxDuration = 60;

// Checks the saved price ranges whose time is over and saves this week's (vercel.json, after the
// close on weekdays). A day it misses is made up for on the next one.
async function handle(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  try {
    return NextResponse.json(await runScorecard());
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Scorecard job failed." }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
