// When to check an alert and when to email about it. Pure functions, no I/O, so they
// are easy to test.

export type RoleId = "day" | "short" | "medium" | "long";
export type LadderState = "signal" | "poor-rr" | "wait-trigger" | "wait-pullback" | "stand-aside" | "no-data";
export type AlertKind = "signal" | "forming";

const MIN = 60_000;

/** New York weekday (0 Sunday) and minutes after midnight. */
export function nyClock(now: Date): { weekday: number; minutes: number; date: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
  return { weekday, minutes: +parts.hour * 60 + +parts.minute, date: `${parts.year}-${parts.month}-${parts.day}` };
}

/**
 * Where we are in the US trading day (New York time, weekdays; exchange holidays simply
 * produce no new candles, so nothing changes and no email goes out).
 *   session      9:30 to 16:10, while intraday candles close
 *   after-close  16:10 to 20:00, when the day's daily candle is final
 *   closed       nights and weekends
 */
export function marketWindow(now: Date): "session" | "after-close" | "closed" {
  const { weekday, minutes } = nyClock(now);
  if (weekday === 0 || weekday === 6) return "closed";
  if (minutes >= 9 * 60 + 30 && minutes < 16 * 60 + 10) return "session";
  if (minutes >= 16 * 60 + 10 && minutes < 20 * 60) return "after-close";
  return "closed";
}

/**
 * How often a candle that can change a role's signal may close. Hours count from 9:30, so
 * theirs close on the half hour (and the last one of the day at 16:00).
 */
export const CLOSES: Record<Exclude<RoleId, "long">, number> = {
  day: 5 * MIN, // 5 minute trigger
  short: 30 * MIN, // 1 hour trigger
  medium: 30 * MIN, // 4 hour trigger, built from 1 hour candles
};
/** Long term has a daily trigger: once after the close is enough. */
const LONG_EVERY = 12 * 60 * MIN;
/** Time for Yahoo to have a candle that just closed. */
const DELAY = 15_000;

/** The same alert is not repeated within this time, even if the signal flickers off and on. */
export const COOLDOWN: Record<RoleId, number> = {
  day: 30 * MIN,
  short: 4 * 60 * MIN,
  medium: 24 * 60 * MIN,
  long: 3 * 24 * 60 * MIN,
};

/**
 * Whether an alert for this role should be read now: as soon as a new candle may have closed
 * since the last look. The signal cannot change in between, so running the job every minute
 * gets the email out within a minute or two of the signal, without reading more prices.
 */
export function isDue(role: RoleId, lastChecked: Date | null, now: Date, force = false): boolean {
  const win = marketWindow(now);
  if (!force) {
    if (win === "closed") return false;
    if (role === "day" && win !== "session") return false;
    if (role === "long" && win !== "after-close") return false;
  }
  if (!lastChecked) return true;
  if (role === "long") return now.getTime() - lastChecked.getTime() >= LONG_EVERY;
  const slot = (d: Date) => Math.floor((d.getTime() - DELAY) / CLOSES[role]);
  return slot(now) > slot(lastChecked);
}

/** Owner advice (src/lib/advice/position.js) worth acting on. */
const OWNER_ACT = ["own-warn", "own-trim", "own-add"];
/** Owner heads-ups, sent only when the member asked to hear when it gets close. */
const OWNER_CLOSE = ["own-lean", "own-lean-close", "own-hold-close"];

/** Whether two remembered states come from the same kind of advice (owner or not). */
const sameKind = (a: string, b: string) => a.startsWith("own-") === b.startsWith("own-");

export type AlertMemory = {
  last_state: string | null;
  last_side: number | null;
  last_sent_state: string | null;
  last_sent_side: number | null;
  last_sent_at: string | null;
};

/**
 * Decide whether a new read deserves an email.
 * - The first read of a new or re-enabled alert only records the state (no email).
 * - "signal": the ladder just turned into a buy signal (time to act) or a downward one (a warning).
 * - "forming": only when the member asked for it, the setup just started forming
 *   (price at the point of interest, waiting for the trigger).
 * Members who said they do not own the stock hear about buying only; owners get
 * decideOwner below.
 */
export function decide(
  prev: AlertMemory,
  next: { state: string; side: number },
  opts: { role: RoleId; notifyForming: boolean; now: Date; owns?: boolean | null },
): AlertKind | null {
  // The first read after someone says they bought or sold is a fresh start, not news.
  if (prev.last_state == null || !sameKind(prev.last_state, next.state)) return null;
  if (opts.owns) return decideOwner(prev, next.state, opts);
  if (prev.last_state === next.state && (prev.last_side ?? 0) === next.side) return null;
  if (!next.side) return null;
  if (opts.owns === false && next.side < 0) return null; // nothing to sell

  let kind: AlertKind | null = null;
  if (next.state === "signal") kind = "signal";
  else if (
    opts.notifyForming &&
    next.state === "wait-trigger" &&
    !(prev.last_state === "signal" && prev.last_side === next.side)
  )
    kind = "forming";
  if (!kind) return null;

  const sentAt = prev.last_sent_at ? Date.parse(prev.last_sent_at) : NaN;
  if (
    prev.last_sent_state === next.state &&
    prev.last_sent_side === next.side &&
    opts.now.getTime() - sentAt < COOLDOWN[opts.role]
  )
    return null;
  return kind;
}

/** For owners: email when the advice becomes a warning, take some profit or add more. */
function decideOwner(prev: AlertMemory, state: string, opts: { role: RoleId; notifyForming: boolean; now: Date }): AlertKind | null {
  if (prev.last_state === state) return null;
  const act = OWNER_ACT.includes(state);
  if (!act && !(opts.notifyForming && OWNER_CLOSE.includes(state))) return null;
  // After a warning, softer versions of the same message are not news.
  if (state.startsWith("own-lean") && prev.last_state === "own-warn") return null;
  // A price hovering near a ceiling can flip "take some profit" on and off, so it rests longer.
  const rest = COOLDOWN[opts.role] * (state === "own-trim" ? 5 : 1);
  if (prev.last_sent_state === state && prev.last_sent_at && opts.now.getTime() - Date.parse(prev.last_sent_at) < rest) return null;
  return act ? "signal" : "forming";
}
