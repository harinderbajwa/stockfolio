// What our research showed at the moment a member decided. It is saved with the decision and never made again
// later, so looking back shows what could be known then and nothing that came after. It holds only research that is
// the same for everyone: no shares, no price paid, no gain.
import type { Facts } from "@/components/plans/facts";
import { readPoints } from "@/lib/chart-rules/points";

export type State = "good" | "look" | "unknown";
export type KnownPoint = { label: string; tile: string; state: State; /** the figures behind it */ used: [string, string][] };
export type Known = { v: 1; points: KnownPoint[]; /** a company, so it reports earnings */ company: boolean; /** the day of its next report, as expected then */ next: string | null; /** made later for a trade from before we saved this, from what was public then */ rebuilt?: boolean };

const cut = (s: unknown, n: number) => String(s).slice(0, n);

export function knownNow(x: Facts): Known {
  const points = readPoints(x).points.map((p): KnownPoint => ({
    label: p.label, tile: x.loading && p.state === "unknown" && p.tile.startsWith("Checking") ? "Not loaded yet" : p.tile, state: p.state, used: p.used.slice(0, 5).map(([k, v]) => [cut(k, 80), cut(v, 80)]),
  }));
  return { v: 1, points, company: !x.basic && !x.fundItself, next: x.next };
}

/** As it comes from the database, or null when there is nothing we can show. */
export function readKnown(v: unknown): Known | null {
  const k = v as Partial<Known> | null | undefined;
  if (!k || k.v !== 1 || !Array.isArray(k.points)) return null;
  const points = k.points.filter((p) => typeof p?.label === "string" && typeof p.tile === "string").map((p): KnownPoint => ({
    label: p.label, tile: p.tile, state: p.state === "good" || p.state === "look" ? p.state : "unknown",
    used: Array.isArray(p.used) ? p.used.filter((u) => Array.isArray(u) && u.length === 2).map(([a, b]) => [String(a), String(b)]) : [],
  }));
  return points.length ? { v: 1, points, company: k.company === true, rebuilt: k.rebuilt === true, next: typeof k.next === "string" && /^\d{4}-\d\d-\d\d$/.test(k.next) ? k.next : null } : null;
}

/** "In 5 days": how far away the next report was on the day of the decision. */
export function reportIn(k: Known, day: string): string {
  if (!k.next || k.next < day) return "No date found";
  const n = Math.round((Date.parse(k.next) - Date.parse(day)) / 86_400_000);
  return n === 0 ? "The same day" : n === 1 ? "The next day" : `${n} days away`;
}
