// Shapes and date rules shared by the Events page and its two routes.
import type { Tone } from "@/lib/portfolio";
import type { EconDay, Report } from "@/lib/yahoo";

/** How far the page looks back and ahead, in days: report dates further ahead are hardly ever set. */
export const BACK = 90, AHEAD = 100;

const DAY = 86_400_000;
export const nyToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(Date.parse(v));

export type Span = { from: string; to: string };
/** The days asked for, kept within what the page can show. Null when they make no sense. */
export function asSpan(from: unknown, to: unknown, today = nyToday()): Span | null {
  if (!isDay(from) || !isDay(to) || from > to) return null;
  const first = addDays(today, -BACK), last = addDays(today, AHEAD);
  if (to < first || from > last) return null;
  return { from: from < first ? first : from, to: to > last ? last : to };
}

/** From /api/events. A part is null when it could not be loaded. */
export type Calendar = { market: EconDay[] | null; mine: Report[] | null; /** stocks the member owns */ owned: number };

export type Sig = { title: string; tone: Tone };
/** From /api/events/effect: what one report did, or could do, to the price and the signal. */
export type Effect = {
  s: string; day: string;
  /** the last signal before it: today's, for a report that is still to come */ now: Sig | null;
  /** once the price has reacted: the move, the signal after, and whether that is better (1), worse (-1) or the same (0) */
  done: { move: number; after: Sig | null; shift: number | null } | null;
  /** until then: the usual move, and the signal after a rise or a fall of that size. Null with too few past reports. */
  ahead: { usual: number; low: number; high: number; rise: (Sig & { shift: number }) | null; fall: (Sig & { shift: number }) | null } | null;
};
