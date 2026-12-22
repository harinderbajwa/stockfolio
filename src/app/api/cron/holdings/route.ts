import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron";
import { syncDue } from "@/lib/brokers/snaptrade";

export const maxDuration = 60;

// Updates SnapTrade holdings that are due. Runs before the alert job (vercel.json), so the
// alert emails go by what members own today.
async function handle(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  try {
    return NextResponse.json(await syncDue());
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Holdings job failed." }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
