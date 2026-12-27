import "server-only";
import { mergePosition } from "@/lib/chart-rules/position";
import type { Holding } from "@/lib/portfolio";
import { createClient } from "@/lib/supabase/server";

/** The table, view or column is not there: its migration has not been run. */
const NOT_SET_UP = ["42P01", "PGRST205", "42703"];

/**
 * Every stock a member owns, typed in or from their broker. For the signed-in member, row level security
 * limits both to their own rows. The admin client sees everyone's, so it must say whose with `userId`.
 */
export async function loadHoldings(db: Awaited<ReturnType<typeof createClient>>, userId?: string): Promise<{ holdings: Holding[]; failed: boolean }> {
  let own = db.from("holdings").select("symbol, owns, paid, shares").eq("owns", true), theirsToo = db.from("imported_positions").select("symbol, shares, paid");
  if (userId) { own = own.eq("user_id", userId); theirsToo = theirsToo.eq("user_id", userId); }
  const [typed, imported] = await Promise.all([own.limit(1000), theirsToo.limit(1000)]);
  const failed = [typed.error, imported.error].some((e) => e && !NOT_SET_UP.includes(e.code));
  const num = (v: unknown) => (v == null ? null : Number(v));
  const mine = new Map((typed.data ?? []).map((r) => [r.symbol as string, { owns: true, paid: num(r.paid), shares: num(r.shares)}]));
  const theirs = new Map((imported.data ?? []).map((r) => [r.symbol as string, { shares: Number(r.shares), paid: num(r.paid) }]));
  const holdings = [...new Set([...mine.keys(), ...theirs.keys()])].map((s) => {
    const p = mergePosition(mine.get(s), theirs.get(s))!;
    const from = theirs.get(s);
    return { s, shares: p.shares, paid: p.paid, ...(from && { broker: true, brokerPaid: from.paid != null }) };
  });
  return { holdings, failed };
}
