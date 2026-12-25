import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron";
import { runRecord } from "@/lib/record";

export const maxDuration = 300;

// Saves every reading of the last close and checks the older ones whose time is over (vercel.json, at
// night, when Yahoo has the final prices). It runs three times: a later run picks up what an earlier one left.
async function handle(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  try {
    return NextResponse.json(await runRecord());
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "The daily record failed." }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
