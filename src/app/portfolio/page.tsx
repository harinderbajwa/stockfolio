import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { mergePosition } from "@/lib/chart-rules/position";
import type { Holding } from "@/lib/portfolio";
import { createClient } from "@/lib/supabase/server";
import { Portfolio } from "@/components/portfolio/portfolio";

export const metadata: Metadata = { title: "Portfolio" };

/** The table, view or column is not there: its migration has not been run. */
const NOT_SET_UP = ["42P01", "PGRST205", "42703"];

export default async function PortfolioPage() {
  const user = await requireUser("/portfolio");
  const db = await createClient();
  const [typed, imported, links, guesses] = await Promise.all([
    db.from("holdings").select("symbol, owns, paid, shares").eq("owns", true).limit(1000),
    db.from("imported_positions").select("symbol, shares, paid").limit(1000),
    db.from("broker_connections").select("method, last_error").eq("active", true).maybeSingle(),
    db.from("imported_positions").select("symbol", { count: "exact", head: true }).eq("estimated", true),
  ]);
  const failed = [typed.error, imported.error].some((e) => e && !NOT_SET_UP.includes(e.code));

  const num = (v: unknown) => (v == null ? null : Number(v));
  const own = new Map<string, Holding>();
  const mine = new Map((typed.data ?? []).map((r) => [r.symbol as string, { owns: true, paid: num(r.paid), shares: num(r.shares), budget: null }]));
  const theirs = new Map((imported.data ?? []).map((r) => [r.symbol as string, { shares: Number(r.shares), paid: num(r.paid) }]));
  for (const s of new Set([...mine.keys(), ...theirs.keys()])) {
    const p = mergePosition(mine.get(s), theirs.get(s))!;
    own.set(s, { s, shares: p.shares, paid: p.paid });
  }
  return <Portfolio user={user.id} holdFor={user.holdFor} holdings={[...own.values()]} failed={failed} problem={links.data?.last_error ?? null} estimated={guesses.count ?? 0} />;
}
