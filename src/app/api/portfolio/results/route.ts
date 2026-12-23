import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { readTrades } from "@/lib/brokers/csv";
import { ownedFrom, type Piece } from "@/lib/brokers/trades";
import { getPast } from "@/lib/prices";
import { compare, type Past, type Results } from "@/lib/results";
import { createClient } from "@/lib/supabase/server";

// The member's uploaded trades next to the S&P 500, for /portfolio/results.

export const maxDuration = 60;
const AT_ONCE = 8, ENOUGH = 40_000;

export type ResultsAnswer = {
  results: Results | null;
  /** They have uploaded a report. */
  trades: boolean;
  /** Stocks whose trades do not add up, usually as the report starts too late. */
  check: string[];
  /** Stocks whose prices could not be loaded this time. */
  unread: string[];
};

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const answer = (a: ResultsAnswer) => NextResponse.json(a, { headers: { "cache-control": "private, no-store" } });
  const db = await createClient();
  try {
    const { data, error } = await db.from("broker_connections").select("accounts").eq("method", "csv").maybeSingle();
    if (error) throw error;
    const on = ((data?.accounts ?? []) as { id: string; on: boolean }[]).filter((a) => a.on).map((a) => a.id);
    if (!on.length) return answer({ results: null, trades: false, check: [], unread: [] });

    const pieces: Piece[] = [], check = new Set<string>();
    for (const [account, trades] of await readTrades(user.id, db)) {
      if (!on.includes(account)) continue;
      const r = ownedFrom(trades);
      for (const p of r.pieces) pieces.push(p);
      r.check.forEach((s) => check.add(s));
    }

    const spy = await getPast("SPY");
    if (!spy) throw new Error("no S&P 500 prices");
    const symbols = [...new Set(pieces.map((p) => p.symbol))], pasts = new Map<string, Past | null>(), unread: string[] = [];
    const began = Date.now();
    let next = 0;
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      while (next < symbols.length) {
        const s = symbols[next++];
        try {
          // What was read is kept for a while, so another try gets further.
          if (Date.now() - began > ENOUGH) throw new Error("out of time");
          pasts.set(s, await getPast(s));
        } catch { unread.push(s); }
      }
    }));
    const missed = new Set(unread);
    return answer({ results: compare(pieces.filter((p) => !missed.has(p.symbol)), pasts, spy), trades: true, check: [...check].sort(), unread: unread.sort() });
  } catch {
    return NextResponse.json({ error: "Could not compare your trades." }, { status: 502 });
  }
}
