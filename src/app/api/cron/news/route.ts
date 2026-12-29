import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron";
import { runNews } from "@/lib/stock-news";

export const maxDuration = 300;

// Looks at the news of every stock we follow and keeps what matters (vercel.json, five times a day, as Yahoo's
// list goes back only hours for the largest companies).
async function handle(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  try {
    return NextResponse.json(await runNews());
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "The news job failed." }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
