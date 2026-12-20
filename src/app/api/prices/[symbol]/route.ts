import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Snapshot of daily prices saved from Yahoo Finance. Rows are [date, open, high, low, close, volume].
// "index" returns the list of tickers. Live data will replace this later.
const DIR = path.join(process.cwd(), "data", "prices");

export async function GET(_req: Request, ctx: RouteContext<"/api/prices/[symbol]">) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) {
    return NextResponse.json({ error: "Sign in to see price data." }, { status: 401 });
  }

  const { symbol } = await ctx.params;
  const name = symbol.toUpperCase() === "INDEX" ? "index" : symbol.toUpperCase();
  if (!/^[A-Z0-9.-]{1,16}$/.test(name) && name !== "index") {
    return NextResponse.json({ error: "Unknown ticker." }, { status: 404 });
  }

  try {
    const body = await readFile(path.join(DIR, `${name}.json`), "utf8");
    return new NextResponse(body, {
      headers: { "content-type": "application/json", "cache-control": "private, max-age=3600" },
    });
  } catch {
    return NextResponse.json({ error: `No data for ${name}.` }, { status: 404 });
  }
}
