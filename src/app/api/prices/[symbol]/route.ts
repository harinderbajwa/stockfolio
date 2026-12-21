import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { fetchDaily, TICKER_RE, TtlCache, type DailyRow } from "@/lib/yahoo";

// Daily prices. Rows are [date, open, high, low, close, volume]. "index" returns the
// list of tickers kept as a saved snapshot. Snapshot tickers are served from disk; any
// other US stock or ETF is fetched from Yahoo Finance and cached for an hour. The
// company name goes in the x-ticker-name header.
const DIR = path.join(process.cwd(), "data", "prices");
const daily = new TtlCache<{ name: string; rows: DailyRow[] }>(60 * 60_000, 300);
const misses = new TtlCache<true>(10 * 60_000, 1000);

export async function GET(_req: Request, ctx: RouteContext<"/api/prices/[symbol]">) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) {
    return NextResponse.json({ error: "Sign in to see price data." }, { status: 401 });
  }

  const { symbol } = await ctx.params;
  const name = symbol.toUpperCase() === "INDEX" ? "index" : symbol.toUpperCase();
  if (name !== "index" && !TICKER_RE.test(name)) {
    return NextResponse.json({ error: "Unknown ticker." }, { status: 404 });
  }

  try {
    const body = await readFile(path.join(DIR, `${name}.json`), "utf8");
    return new NextResponse(body, {
      headers: { "content-type": "application/json", "cache-control": "private, max-age=3600" },
    });
  } catch {
    if (name === "index") return NextResponse.json({ error: "No ticker list." }, { status: 500 });
  }

  const hit = daily.get(name);
  if (hit) return rows(hit);
  if (misses.get(name)) return notFound(name);
  try {
    const got = await fetchDaily(name);
    if (got.rows.length < 2) throw new Error("too short");
    daily.set(name, got);
    return rows(got);
  } catch (e) {
    const stale = daily.get(name, true);
    if (stale) return rows(stale);
    if (e instanceof Error && /^upstream 5|timeout|fetch failed/i.test(e.message)) {
      return NextResponse.json({ error: `Prices for ${name} are unavailable right now.` }, { status: 502 });
    }
    misses.set(name, true);
    return notFound(name);
  }
}

function rows(d: { name: string; rows: DailyRow[] }) {
  return NextResponse.json(d.rows, {
    headers: { "cache-control": "private, max-age=3600", "x-ticker-name": encodeURIComponent(d.name) },
  });
}

function notFound(sym: string) {
  return NextResponse.json({ error: `No US stock or ETF found for ${sym}.` }, { status: 404 });
}
