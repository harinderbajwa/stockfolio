// Prices from outside regular market hours. In New York time, regular trading runs from
// 9:30 AM to 4 PM, pre-market from 4 AM and after-hours until 8 PM. Few shares trade then,
// so these prices are only ever shown beside the regular price; signals never use them.
// Pure, so the server and the pages can share it.

export type Session = "pre" | "post";
/** Latest trade outside regular hours: its price and time, in seconds since 1970. */
export type Extended = { price: number; at: number; session: Session };

export const SESSION_NAMES: Record<Session, string> = { pre: "Pre-market", post: "After hours" };

const NEW_YORK = "America/New_York";
const newYorkDay = (secs: number) => new Date(secs * 1000).toLocaleDateString("en-CA", { timeZone: NEW_YORK });

/**
 * Picks the latest trade made after the last regular one, or null when there is none or the
 * market is open. Comparing with the last regular trade, not the clock, also gets short
 * trading days right.
 * @param times start of each candle, oldest first, including those outside regular hours
 * @param regularAt time of the last regular trade
 * @param regular regular hours of the current trading day
 */
export function latestExtended(
  times: number[], closes: (number | null)[], regularAt: number, regular: { start: number; end: number } | undefined, now = Date.now() / 1000,
): Extended | null {
  if (regular && now >= regular.start && now < regular.end) return null;
  for (let i = times.length - 1; i >= 0 && times[i] > regularAt; i--) {
    const price = closes[i];
    if (price == null || !(price > 0)) continue;
    return { price, at: times[i], session: newYorkDay(times[i]) === newYorkDay(regularAt) ? "post" : "pre" };
  }
  return null;
}

/** "8:05 AM ET", with the day in front when it was not today: "Fri 7:59 PM ET". */
export function extendedTime(at: number, now = Date.now() / 1000): string {
  return `${new Date(at * 1000).toLocaleString("en-US", {
    timeZone: NEW_YORK, hour: "numeric", minute: "2-digit", ...(newYorkDay(at) === newYorkDay(now) ? {} : { weekday: "short" }),
  })} ET`;
}
