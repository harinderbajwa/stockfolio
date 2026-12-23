import "server-only";
import { mergePosition } from "@/lib/chart-rules/position";
import type { Holding } from "@/lib/portfolio";
import { createClient } from "@/lib/supabase/server";

/** The table, view or column is not there: its migration has not been run. */
const NOT_SET_UP = ["42P01", "PGRST205", "42703"];

/** Every stock the signed-in member owns, typed in or from their broker. Row level security limits both to their own rows. */
export async function loadHoldings(db: Awaited<ReturnType<typeof createClient>>): Promise<{ holdings: Holding[]; failed: boolean }> {
  const [typed, imported] = await Promise.all([
    db.from("holdings").select("symbol, owns, paid, shares").eq("owns", true).limit(1000),
    db.from("imported_positions").select("symbol, shares, paid").limit(1000),
  ]);
  const failed = [typed.error, imported.error].some((e) => e && !NOT_SET_UP.includes(e.code));
  const num = (v: unknown) => (v == null ? null : Number(v));
  const mine = new Map((typed.data ?? []).map((r) => [r.symbol as string, { owns: true, paid: num(r.paid), shares: num(r.shares), budget: null }]));
  const theirs = new Map((imported.data ?? []).map((r) => [r.symbol as string, { shares: Number(r.shares), paid: num(r.paid) }]));
  const holdings = [...new Set([...mine.keys(), ...theirs.keys()])].map((s) => {
    const p = mergePosition(mine.get(s), theirs.get(s))!;
    return { s, shares: p.shares, paid: p.paid };
  });
  return { holdings, failed };
}
