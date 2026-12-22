import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { searchTickers, TtlCache, type Match } from "@/lib/yahoo";

// Ticker search for the chart page: /api/search?q=apple. Matches the saved snapshot
// tickers first, then asks Yahoo Finance, keeping US stocks and ETFs only.
const INDEX = path.join(process.cwd(), "data", "prices", "index.json");
const cache = new TtlCache<Match[]>(24 * 60 * 60_000, 2000);

export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) {
    return NextResponse.json({ error: "Sign in to search tickers." }, { status: 401 });
  }

  const q = (req.nextUrl.searchParams.get("q") || "").trim().slice(0, 40);
  if (!q) return NextResponse.json([]);
  const key = q.toLowerCase();

  const local = (JSON.parse(await readFile(INDEX, "utf8")) as { s: string; n: string; x: string }[])
    .filter((t) => t.s.toLowerCase().startsWith(key) || t.n.toLowerCase().includes(key))
    .map((t) => ({ s: t.s, n: t.n, x: t.x }));

  let remote = cache.get(key);
  if (!remote) {
    try {
      remote = await searchTickers(q);
      cache.set(key, remote);
    } catch {
      remote = cache.get(key, true) ?? [];
    }
  }

  const seen = new Set<string>();
  const out = [...local, ...remote].filter((m) => !seen.has(m.s) && seen.add(m.s)).slice(0, 10);
  return NextResponse.json(out, { headers: { "cache-control": "private, max-age=3600" } });
}
