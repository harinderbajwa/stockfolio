import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { decisions, lookBack, type LogRow, type LookBack } from "@/lib/look-back";
import { getPast } from "@/lib/prices";
import type { Past } from "@/lib/results";
import { createClient } from "@/lib/supabase/server";

// What the member decided and what came of it, for "Your decisions" on the Portfolio page.

export const maxDuration = 60;
const AT_ONCE = 8, ENOUGH = 40_000, PAGE = 1000;

export type DecisionsAnswer = {
  list: LookBack[];
  /** The migration that adds this has not been run. */ missing?: boolean;
  /** Stocks whose prices could not be loaded this time. */ unread: string[];
};

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const answer = (a: DecisionsAnswer) => NextResponse.json(a, { headers: { "cache-control": "private, no-store" } });
  const db = await createClient();
  try {
    const rows: LogRow[] = [], old = "id, symbol, at, kind, text, price, owned, hold_for, sure, why, about";
    let columns = `${old}, facts`;
    for (let at = 0; ; at += PAGE) {
      const { data, error } = await db.from("plan_log").select(columns).in("kind", ["reason", "answer", "decision", "review", "again"]).order("id").range(at, at + PAGE - 1);
      if (error?.code === "42703" && columns !== old) { columns = old; at -= PAGE; continue; } // the replay migration has not been run
      if (error) {
        if (["42703", "42P01", "PGRST205"].includes(error.code)) return answer({ list: [], missing: true, unread: [] });
        throw error;
      }
      rows.push(...(data as unknown as LogRow[]));
      if (data.length < PAGE) break;
    }
    const symbols = [...new Set(decisions(rows).map((d) => d.symbol))];
    if (!symbols.length) return answer({ list: [], unread: [] });

    const spy = await getPast("SPY");
    if (!spy) throw new Error("no S&P 500 prices");
    const pasts = new Map<string, Past | null>(), unread: string[] = [], began = Date.now();
    let next = 0;
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      while (next < symbols.length) {
        const s = symbols[next++];
        try {
          if (Date.now() - began > ENOUGH) throw new Error("out of time");
          pasts.set(s, await getPast(s));
        } catch { unread.push(s); }
      }
    }));
    return answer({ list: lookBack(rows, pasts, spy), unread: unread.sort() });
  } catch {
    return NextResponse.json({ error: "Could not load your decisions." }, { status: 502 });
  }
}
