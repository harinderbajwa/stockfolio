import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Intraday candles for the time frame ladder (day and short-term roles need 5 minute,
// 15 minute and 1 hour charts). Fetched from Yahoo Finance's chart API on the server and
// cached in memory. Yahoo is unofficial and unlicensed for redistribution: fine for the
// prototype, to be replaced by a licensed feed before launch.
//
// Rows are [time, open, high, low, close, volume]; time is seconds since 1970 shifted to
// New York local time, so a chart drawn in UTC shows exchange hours. Only closed candles
// are returned.

const INTERVALS: Record<string, { range: string; secs: number; ttl: number }> = {
  "5m": { range: "60d", secs: 300, ttl: 5 * 60_000 },
  "15m": { range: "60d", secs: 900, ttl: 10 * 60_000 },
  "1h": { range: "2y", secs: 3600, ttl: 30 * 60_000 },
};

type Row = [number, number, number, number, number, number];
const cache = new Map<string, { at: number; rows: Row[] }>();
const INDEX = path.join(process.cwd(), "data", "prices", "index.json");

async function knownTickers(): Promise<Set<string>> {
  const list = JSON.parse(await readFile(INDEX, "utf8")) as { s: string }[];
  return new Set(list.map((x) => x.s));
}

export async function GET(req: NextRequest, ctx: RouteContext<"/api/bars/[symbol]">) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) {
    return NextResponse.json({ error: "Sign in to see price data." }, { status: 401 });
  }

  const { symbol } = await ctx.params;
  const sym = symbol.toUpperCase();
  const tf = req.nextUrl.searchParams.get("tf") || "1h";
  const iv = INTERVALS[tf];
  if (!iv) return NextResponse.json({ error: "Unknown time frame." }, { status: 400 });
  if (!(await knownTickers()).has(sym)) return NextResponse.json({ error: `No data for ${sym}.` }, { status: 404 });

  const key = `${sym}:${tf}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < iv.ttl) return json(hit.rows);

  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${iv.range}&interval=${tf}&includePrePost=false`;
    const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" }, cache: "no-store" });
    if (!r.ok) throw new Error(`upstream ${r.status}`);
    const body = await r.json();
    const res = body?.chart?.result?.[0];
    if (!res?.timestamp) throw new Error("no rows");
    const q = res.indicators.quote[0];
    const offset: number = res.meta?.gmtoffset ?? -5 * 3600;
    const now = Date.now() / 1000;
    const rows: Row[] = [];
    res.timestamp.forEach((ts: number, i: number) => {
      const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
      if ([o, h, l, c].some((x) => x == null || !isFinite(x))) return;
      if (ts + iv.secs > now) return; // still forming
      rows.push([ts + offset, +o.toFixed(4), +h.toFixed(4), +l.toFixed(4), +c.toFixed(4), q.volume[i] || 0]);
    });
    cache.set(key, { at: Date.now(), rows });
    return json(rows);
  } catch {
    if (hit) return json(hit.rows);
    return NextResponse.json({ error: `Intraday data for ${sym} is unavailable right now.` }, { status: 502 });
  }
}

function json(rows: Row[]) {
  return NextResponse.json(rows, { headers: { "cache-control": "private, max-age=300" } });
}
