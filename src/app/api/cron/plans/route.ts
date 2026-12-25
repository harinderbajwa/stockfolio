import { NextResponse, type NextRequest } from "next/server";
import { runPlans } from "@/lib/alerts/watch";
import { cronAuthorized } from "@/lib/cron";

// Checks what members asked us to watch in their plans. Called by Vercel Cron (vercel.json) once a day after
// the close with `Authorization: Bearer <CRON_SECRET>`. What happened shows on the site also without email.

export const maxDuration = 300;

async function handle(req: NextRequest) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  try {
    return NextResponse.json(await runPlans());
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Plan job failed." }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
