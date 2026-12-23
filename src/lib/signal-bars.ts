import "server-only";
import { roleById, TIMEFRAMES } from "@/lib/chart-rules/ladder";
import type { RoleId } from "@/lib/hold";
import { getDaily, getIntraday } from "@/lib/prices";

type Bar = { t: string | number; o: number; h: number; l: number; c: number; v: number };
const toBars = (rows: (string | number)[][]) => rows.map((a) => ({ t: a[0], o: a[1], h: a[2], l: a[3], c: a[4], v: a[5] }) as Bar);

/** The candles a holding time's signal is read from, by source interval. `complete` is false when some could not be loaded. */
export async function loadBars(sym: string, role: RoleId): Promise<{ name: string; src: Record<string, Bar[]>; complete: boolean }> {
  const r = roleById[role];
  const intraday = [...new Set([r.bias, r.setup, r.trigger].map((tf) => TIMEFRAMES[tf as keyof typeof TIMEFRAMES].src))].filter((s) => s !== "1d");
  let complete = true;
  const [daily, ...bars] = await Promise.all([
    getDaily(sym),
    ...intraday.map((s) => getIntraday(sym, s).catch(() => { complete = false; return []; })),
  ]);
  return { name: daily.name, src: Object.fromEntries([["1d", toBars(daily.rows)], ...intraday.map((s, i) => [s, toBars(bars[i])])]), complete };
}
