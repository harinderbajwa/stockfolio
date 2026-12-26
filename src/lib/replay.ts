// Decision Replay for trades from an uploaded report. Pure.
import { LOOK_BACK, later, type LookBack } from "@/lib/look-back";
import type { Trade } from "@/lib/brokers/trades";
import type { RoleId } from "@/lib/hold";
import type { Known } from "@/lib/known";

export type OldTrade = { s: string; day: string; kind: "buy" | "sell"; /** average for a share, as it was that day */ price: number | null };
/** `again` is what they said when they replayed it, or null when they have not. */
export type ReplayList = { trades: (OldTrade & { again: string | null })[]; missing?: boolean };
/** What was known, and what came of it once they have answered. */
export type ReplayDay = { known: Known | null; moved: LookBack["moved"]; due: string; again: string | null };

/** The day we look at what came of a trade, by how long they hold now. How long they meant to hold then is not known. */
export const dueAfter = (day: string, hold: RoleId) => later(day, LOOK_BACK[hold]);

/**
 * Trades they chose themselves whose time is over, newest first. Several of one stock on one day are one decision.
 * @param noted `${symbol} ${day}` of decisions that they wrote down, which are looked back on already
 */
export function oldTrades(all: Trade[], hold: RoleId, last: string, noted: Set<string>): OldTrade[] {
  const by = new Map<string, OldTrade & { n: number; sum: number; whole: boolean }>();
  for (const t of all) {
    if ((t.kind !== "buy" && t.kind !== "sell") || t.auto || noted.has(`${t.symbol} ${t.date}`) || dueAfter(t.date, hold) > last) continue;
    const key = `${t.symbol} ${t.date} ${t.kind}`, n = Math.abs(t.shares), x = by.get(key) ?? { s: t.symbol, day: t.date, kind: t.kind, price: null, n: 0, sum: 0, whole: true };
    x.n += n; x.sum += n * (t.price ?? 0); x.whole &&= t.price != null;
    by.set(key, x);
  }
  return [...by.values()].map(({ s, day, kind, n, sum, whole }) => ({ s, day, kind, price: whole && n > 0 ? sum / n : null })).sort((a, b) => b.day.localeCompare(a.day) || a.s.localeCompare(b.s) || a.kind.localeCompare(b.kind));
}
