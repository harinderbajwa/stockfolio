// The sums and shapes behind the portfolio page. Pure, so it is easy to test.
import { HEAVY } from "@/lib/chart-rules/position";
import type { Extended, Session } from "@/lib/session";

/** One stock the member owns. Shares and price paid are optional when they typed it in. */
export type Holding = { s: string; shares: number | null; paid: number | null };
export type Tone = "up" | "wait" | "down" | "off";
export type StockSignal = {
  s: string; name: string; /** daily closes, oldest first */ spark: number[];
  /** the last three are what the chart did, for members who write their own plan */ key: "add" | "hold" | "trim" | "lean" | "warn" | "none" | "up" | "flat" | "down"; tone: Tone; icon: string; title: string;
};
export type History = {
  /** Day the oldest shares still held were bought. */
  since: Record<string, string>;
  /** Everything sold, by stock. Gain and cost are null when some price is not known. */
  sold: { s: string; gain: number | null; cost: number | null; last: string }[];
};
export type Quote = { price: number; prev: number | null; fund: boolean; ext?: Extended | null };

export type Line = Holding & {
  worth: number | null;
  /** Gain or loss in dollars, and as a part of what was paid. */
  gain: number | null; gainPct: number | null;
  /** Part of everything with a known worth. */
  part: number | null;
  heavy: boolean;
};

export type Totals = { worth: number; gain: number | null; gainPct: number | null; day: number | null; dayPct: number | null; /** stocks left out of the gain, as the price paid is not known */ unpaid: number; /** stocks left out of every total */ unpriced: number };

/**
 * What everything has gained or lost since the last close, from pre-market or after-hours
 * trades. Only the newest session counts; a stock without a trade in it has not moved.
 */
export function outsideHours(lines: Line[], quotes: Record<string, Quote>): { session: Session; at: number; change: number; part: number } | null {
  const traded = lines.flatMap((l) => { const ext = quotes[l.s]?.ext; return ext && l.worth != null ? [{ l, ext }] : []; });
  if (!traded.length) return null;
  const last = traded.reduce((a, b) => (b.ext.at > a.ext.at ? b : a)).ext;
  const change = traded.filter((x) => x.ext.session === last.session).reduce((t, { l, ext }) => t + l.shares! * (ext.price - quotes[l.s].price), 0);
  return { session: last.session, at: last.at, change, part: change / lines.reduce((t, l) => t + (l.worth ?? 0), 0) };
}

/** Adds everything up. Stocks without a share count or a price stay in the list but not in the totals. */
export function sumUp(holdings: Holding[], quotes: Record<string, Quote>): { lines: Line[]; totals: Totals } {
  let worth = 0, cost = 0, costed = 0, day = 0, before = 0, unpaid = 0, unpriced = 0;
  const lines: Line[] = holdings.map((h) => {
    const q = quotes[h.s], w = q && h.shares ? h.shares * q.price : null;
    if (w == null) unpriced++;
    else {
      worth += w;
      if (h.paid) { costed += w; cost += h.shares! * h.paid; } else unpaid++;
      if (q.prev) { day += h.shares! * (q.price - q.prev); before += h.shares! * q.prev; }
    }
    return { ...h, worth: w, part: null, heavy: false, gain: w != null && h.paid ? w - h.shares! * h.paid : null, gainPct: q && h.paid ? q.price / h.paid - 1 : null };
  });
  const counted = lines.filter((l) => l.worth != null).length;
  for (const l of lines) if (l.worth != null && worth) {
    l.part = l.worth / worth;
    l.heavy = counted > 1 && l.part > HEAVY && !quotes[l.s].fund;
  }
  return {
    lines,
    totals: { worth, gain: cost ? costed - cost : null, gainPct: cost ? costed / cost - 1 : null, day: before ? day : null, dayPct: before ? day / before : null, unpaid, unpriced },
  };
}

/** From readMix in src/lib/chart-rules/risk.js, which says what each part means. */
export type MixRisk = { low: number; high: number; fall: number; risk: { s: string; part: number; share: number }[]; left: string[] };

/** From src/lib/chart-rules/together.js: the tickers that moved together, and what each group moved most like, such as "chip stocks". */
export type Together = { groups: { in: string[]; like: string | null }[]; alone: string[]; market: string[]; left: string[] };

export type Tile<T> = { item: T; x: number; y: number; w: number; h: number };

/** Lays items out as tiles whose areas match their values, keeping each as square as it can (a squarified treemap). */
export function treemap<T>(items: { item: T; value: number }[], width: number, height: number): Tile<T>[] {
  const total = items.reduce((t, i) => t + i.value, 0), out: Tile<T>[] = [];
  if (!total || width <= 0 || height <= 0) return out;
  const rest = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value).map((i) => ({ item: i.item, area: (i.value / total) * width * height }));
  let x = 0, y = 0, w = width, h = height;
  while (rest.length) {
    const side = Math.min(w, h);
    // Add tiles to this row for as long as that makes its worst shape better.
    const worst = (n: number) => {
      const row = rest.slice(0, n), sum = row.reduce((t, r) => t + r.area, 0);
      return Math.max(...row.map((r) => Math.max((side * side * r.area) / (sum * sum), (sum * sum) / (side * side * r.area))));
    };
    let n = 1;
    while (n < rest.length && worst(n + 1) <= worst(n)) n++;
    const row = rest.splice(0, n), depth = row.reduce((t, r) => t + r.area, 0) / side;
    let at = 0;
    for (const r of row) {
      const len = r.area / depth;
      out.push(w >= h ? { item: r.item, x, y: y + at, w: depth, h: len } : { item: r.item, x: x + at, y, w: len, h: depth });
      at += len;
    }
    if (w >= h) { x += depth; w -= depth; } else { y += depth; h -= depth; }
  }
  return out;
}

/** "3 months", "2 years": how long since a day. */
export function heldFor(since: string, now = Date.now()): string {
  const days = Math.max(1, Math.floor((now - Date.parse(since)) / 86_400_000));
  const [n, unit] = days < 45 ? [days, "day"] : days < 731 ? [Math.round(days / 30.44), "month"] : [Math.floor(days / 365.25), "year"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}
