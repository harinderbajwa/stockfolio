import { NextResponse, type NextRequest } from "next/server";
import { factVerdict } from "@/lib/chart-rules/facts";
import { asRole, type RoleId } from "@/lib/hold";
import { barsFor, readFrame, readLadder, roleById } from "@/lib/chart-rules/ladder";
import type { StockSignal } from "@/lib/portfolio";
import { loadBars } from "@/lib/signal-bars";
import { createClient } from "@/lib/supabase/server";
import { TICKER_RE, TtlCache } from "@/lib/yahoo";

// What the price of each stock has been doing: /api/portfolio/signals?role=medium&s=AAPL,MSFT (at most 8 at a
// time). It is the same for every member, by the same prices and rules as Charts, so the two pages always
// agree. It does not look at who asks or what they own.

export const maxDuration = 60;
const MAX = 8;
/** Trading days in the small price line: about six months. */
const SPARK = 126;

type Read = Omit<StockSignal, "s">;
const reads = new TtlCache<Read>(10 * 60_000, 1000);

async function read(sym: string, role: RoleId): Promise<Read> {
  const key = `${sym}:${role}`, hit = reads.get(key);
  if (hit) return hit;
  const r = roleById[role], { name, src, complete } = await loadBars(sym, role);
  const frame = (tf: string) => readFrame(barsFor(tf, src)!, tf);
  const { key: did, tone, icon, title } = factVerdict(readLadder({ bias: frame(r.bias), setup: frame(r.setup), trigger: frame(r.trigger) }, r, {}));
  const out = { name, spark: src["1d"].slice(-SPARK).map((x) => x.c), key: did, tone, icon, title };
  if (complete) reads.set(key, out);
  return out;
}

export async function GET(req: NextRequest) {
  const db = await createClient();
  const { data: auth } = await db.auth.getClaims();
  if (!auth?.claims?.sub) return NextResponse.json({ error: "Sign in to see your stocks." }, { status: 401 });
  const role = asRole(req.nextUrl.searchParams.get("role"));
  if (!role) return NextResponse.json({ error: "Unknown holding time." }, { status: 400 });
  const symbols = [...new Set((req.nextUrl.searchParams.get("s") ?? "").toUpperCase().split(","))].filter((s) => TICKER_RE.test(s)).slice(0, MAX);

  const signals = await Promise.all(symbols.map(async (s): Promise<StockSignal | null> => {
    try {
      return { s, ...(await read(s, role)) };
    } catch {
      return null; // the page says it could not be checked
    }
  }));
  return NextResponse.json(signals.filter(Boolean), { headers: { "cache-control": "private, no-store" } });
}
