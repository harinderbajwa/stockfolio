import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { readAverages, readTrades } from "@/lib/brokers/csv";
import { ownedFrom } from "@/lib/brokers/trades";
import type { History } from "@/lib/portfolio";
import { createClient } from "@/lib/supabase/server";

// What the member's uploaded trades say about the past: how long they have held each stock,
// and the profit or loss on what they sold. Empty when they have not uploaded a report.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const db = await createClient();
  const out: History = { since: {}, sold: [] };
  const { data } = await db.from("broker_connections").select("accounts").eq("method", "csv").maybeSingle();
  const on = ((data?.accounts ?? []) as { id: string; on: boolean }[]).filter((a) => a.on).map((a) => a.id);
  if (!on.length) return NextResponse.json(out);

  try {
    const sold = new Map<string, History["sold"][number]>();
    const [byAccount, averages] = await Promise.all([readTrades(user.id, db), readAverages(user.id, db)]);
    for (const [account, trades] of byAccount) {
      if (!on.includes(account)) continue;
      const r = ownedFrom(trades, averages.get(account));
      for (const o of r.owned) if (!out.since[o.symbol] || o.since < out.since[o.symbol]) out.since[o.symbol] = o.since;
      for (const x of r.sales) {
        const gain = x.proceeds == null || x.cost == null ? null : x.proceeds - x.cost;
        const old = sold.get(x.symbol);
        if (!old) sold.set(x.symbol, { s: x.symbol, gain, cost: x.cost, last: x.date });
        else {
          old.gain = old.gain == null || gain == null ? null : old.gain + gain;
          old.cost = old.cost == null || x.cost == null ? null : old.cost + x.cost;
          if (x.date > old.last) old.last = x.date;
        }
      }
    }
    out.sold = [...sold.values()];
    return NextResponse.json(out, { headers: { "cache-control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not read your trades." }, { status: 502 });
  }
}
