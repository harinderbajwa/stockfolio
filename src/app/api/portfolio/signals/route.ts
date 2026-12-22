import { NextResponse, type NextRequest } from "next/server";
import { asRole, type RoleId } from "@/lib/hold";
import { barsFor, readFrame, readLadder, roleById, TIMEFRAMES } from "@/lib/chart-rules/ladder";
import { adviseFor, mergePosition } from "@/lib/chart-rules/position";
import { getDaily, getIntraday } from "@/lib/prices";
import type { StockSignal } from "@/lib/portfolio";
import { createClient } from "@/lib/supabase/server";
import { TICKER_RE, TtlCache } from "@/lib/yahoo";

// Today's advice for stocks the member owns: /api/portfolio/signals?role=medium&s=AAPL,MSFT
// (at most 8 at a time). Same prices, rules and wording as the Trade signal card on /charts,
// so the two pages always agree.

export const maxDuration = 60;
const MAX = 8;
/** Trading days in the small price line: about six months. */
const SPARK = 126;

type Read = { name: string; spark: number[]; R: { bias: unknown; setup: unknown; trigger: unknown }; L: ReturnType<typeof readLadder> };
const reads = new TtlCache<Read>(10 * 60_000, 1000);

const money = (v: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: v >= 1000 ? 0 : 2 }).format(v);

async function read(sym: string, role: RoleId): Promise<Read> {
  const key = `${sym}:${role}`, hit = reads.get(key);
  if (hit) return hit;
  const r = roleById[role], tfs = { bias: r.bias, setup: r.setup, trigger: r.trigger };
  const intraday = [...new Set(Object.values(tfs).map((tf) => TIMEFRAMES[tf as keyof typeof TIMEFRAMES].src))].filter((s) => s !== "1d");
  let complete = true;
  const [daily, ...bars] = await Promise.all([
    getDaily(sym),
    ...intraday.map((s) => getIntraday(sym, s).catch(() => { complete = false; return []; })),
  ]);
  const toBars = (rows: (string | number)[][]) => rows.map((a) => ({ t: a[0], o: a[1], h: a[2], l: a[3], c: a[4], v: a[5] }));
  const src = Object.fromEntries([["1d", toBars(daily.rows)], ...intraday.map((s, i) => [s, toBars(bars[i])])]);
  const frame = (tf: string) => readFrame(barsFor(tf, src)!, tf);
  const R = { bias: frame(tfs.bias), setup: frame(tfs.setup), trigger: frame(tfs.trigger) };
  const L = readLadder(R, r, { fmt: money });
  // The advice does not need the candles themselves, so do not keep them in memory.
  const light = Object.fromEntries(Object.entries(R).map(([k, f]) => [k, { ...f, bars: undefined }])) as Read["R"];
  const out = { name: daily.name, spark: daily.rows.slice(-SPARK).map((x) => x[4]), R: light, L };
  if (complete) reads.set(key, out);
  return out;
}

export async function GET(req: NextRequest) {
  const db = await createClient();
  const { data: auth } = await db.auth.getClaims();
  if (!auth?.claims?.sub) return NextResponse.json({ error: "Sign in to see your signals." }, { status: 401 });
  const role = asRole(req.nextUrl.searchParams.get("role"));
  if (!role) return NextResponse.json({ error: "Unknown holding time." }, { status: 400 });
  const symbols = [...new Set((req.nextUrl.searchParams.get("s") ?? "").toUpperCase().split(","))].filter((s) => TICKER_RE.test(s)).slice(0, MAX);

  // Row level security limits both to the member's own rows.
  const [typed, imported] = await Promise.all([
    db.from("holdings").select("symbol, owns, paid, shares, budget").in("symbol", symbols),
    db.from("imported_positions").select("symbol, shares, paid").in("symbol", symbols),
  ]);
  const num = (v: unknown) => (v == null ? null : Number(v));
  const signals = await Promise.all(symbols.map(async (s): Promise<StockSignal | null> => {
    const t = typed.data?.find((x) => x.symbol === s), i = imported.data?.find((x) => x.symbol === s);
    const pos = mergePosition(
      t && { owns: t.owns, paid: num(t.paid), shares: num(t.shares), budget: num(t.budget) },
      i && { shares: Number(i.shares), paid: num(i.paid) },
    );
    if (!pos?.owns) return null;
    try {
      const { name, spark, L, R } = await read(s, role);
      const A = adviseFor(L, R as Parameters<typeof adviseFor>[1], pos, money)!;
      return { s, name, spark, key: A.key as StockSignal["key"], tone: A.tone, icon: A.icon, title: A.title };
    } catch {
      return null; // the page says it could not be checked
    }
  }));
  return NextResponse.json(signals.filter(Boolean), { headers: { "cache-control": "private, no-store" } });
}
