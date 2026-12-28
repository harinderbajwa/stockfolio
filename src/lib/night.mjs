// The overnight price. Since December 6, 2026 US stocks also trade from 9 PM to 4 AM New York time, on the nights from
// Sunday to Thursday. Yahoo's candles stop at 8 PM. Its field `fulldayPrice` goes on: checked on Dec 28, 2026 at 2:24 AM
// against the overnight price on Yahoo's own page (a cent apart, 15 seconds later). It has no name for the
// session and no time of the trade, so it only counts here at night, and only when it differs from the last price we know.

const clock = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", hourCycle: "h23" });
const NIGHT = 7 * 3600;

/**
 * Whether US stocks trade overnight at this moment.
 * @param {number} now in seconds since 1970
 * @param {number | undefined} preStart when Yahoo says pre-market of its current trading day begins. After a holiday or
 *   a weekend this is days away, which tells a closed night from an open one.
 */
export function atNight(now, preStart) {
  const parts = Object.fromEntries(clock.formatToParts(now * 1000).map((p) => [p.type, p.value])), hour = Number(parts.hour);
  const evening = hour >= 21 && ["Sun", "Mon", "Tue", "Wed", "Thu"].includes(parts.weekday);
  const morning = hour < 4 && ["Mon", "Tue", "Wed", "Thu", "Fri"].includes(parts.weekday);
  if (preStart != null && preStart > now) return (evening || morning) && preStart - now <= NIGHT;
  return evening || morning; // Yahoo may still give the day that has just ended
}

/**
 * The price of the night, or null when there is none.
 * @param {unknown} full Yahoo's fulldayPrice
 * @param {number} regular last regular price
 * @param {number | null} last latest price outside regular hours that has a time
 */
export function nightPrice(full, regular, last, now, preStart) {
  if (typeof full !== "number" || !(full > 0) || !atNight(now, preStart)) return null;
  const known = last ?? regular;
  if (Math.abs(full - known) < 0.005 || Math.abs(full - regular) < 0.005) return null; // no trade tonight yet
  if (full < known * 0.55 || full > known * 1.8) return null; // a split that only one of the two prices knows about
  return full;
}
