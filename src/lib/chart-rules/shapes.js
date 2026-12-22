// Finds one well-known shape on a chart, so the page can draw it and explain it.
//
// Shapes only help someone read the chart. They never change a signal, the health check or an
// email: on 164 large US stocks (1995 to 2026) no shape told us how a stock would do next.
// Sizes are measured in typical candle sizes (ATR), so the same limits work on every time frame.
// Pure functions, no I/O. The wording is in plain.js.

import { atrArr, swings } from './engine.js';
import { N } from './settings.js';

/** @typedef {{ t: any, o: number, h: number, l: number, c: number, v: number }} Bar */
/** @typedef {{ i: number, p: number }} Point a candle (its place in the list) and a price */
/** @typedef {'range'|'triangle-rising'|'triangle-falling'|'triangle-even'|'head-top'|'head-bottom'|'cup'|'equal-highs'|'equal-lows'} Kind */
/**
 * @typedef {object} Shape
 * @property {Kind} kind
 * @property {'forming'|'up'|'down'|'back'} state still inside, closed above, closed below, or closed outside and came back
 * @property {1|-1|0} broke which way it closed outside, 0 when it has not
 * @property {number|null} brokeAt the candle that closed outside
 * @property {number} from first candle of the shape
 * @property {number|null} above the price it must close above to leave the shape
 * @property {number|null} below the price it must close below to leave the shape
 * @property {Point[]} touches the turning points it is made of
 * @property {Point[][]} lines what to draw
 */

const LOOKBACK = 320;
const line = (a, b) => i => a.p + (b.p - a.p) * (i - a.i) / (b.i - a.i);
const spread = pts => Math.max(...pts.map(s => s.p)) - Math.min(...pts.map(s => s.p));
const flat = p => () => p;

/** Whether the closes from a to b stay between two lines, give or take half a candle. */
function inside(d, a, b, top, bottom, A) {
  let out = 0;
  for (let i = a; i <= b; i++) if (d[i].c > top(i) + A / 2 || d[i].c < bottom(i) - A / 2) out++;
  return out <= (b - a) * 0.02;
}

/** What happened after the shape was complete at candle `end`. Null when it is over. */
function outcome(d, end, top, bottom, A) {
  const n = d.length - 1, slack = A * N.shapeBreak;
  let broke = 0, at = null;
  for (let i = end + 1; i <= n; i++) {
    const c = d[i].c, side = c > top(i) + slack ? 1 : c < bottom(i) - slack ? -1 : 0;
    if (!side) continue;
    if (!broke) { broke = side; at = i; } else if (side !== broke) return null;
  }
  if (!broke) return { state: 'forming', broke, brokeAt: null };
  if (n - at > N.shapeRecent) return null;
  const level = broke > 0 ? top(n) : bottom(n);
  return { state: (d[n].c - level) * broke >= 0 ? broke > 0 ? 'up' : 'down' : 'back', broke, brokeAt: at };
}

/** A flat box, or swings that keep getting smaller. Needs five turning points or more. */
function boxOrTriangle(d, z, A) {
  for (let m = Math.min(12, z.length); m >= 5; m--) {
    const q = z.slice(-m), H = q.filter(s => s.type === 'H'), L = q.filter(s => s.type === 'L');
    const from = q[0].i, end = q[m - 1].i;
    if (end - from < N.shapeMin || H.length < 2 || L.length < 2) continue;
    const hi = H.reduce((s, x) => s + x.p, 0) / H.length, lo = L.reduce((s, x) => s + x.p, 0) / L.length, tol = A * N.shapeLevel;
    if (hi - lo >= A * N.shapeHeight && spread(H) <= tol && spread(L) <= tol && inside(d, from, end, flat(hi), flat(lo), A))
      return { kind: 'range', from, end, top: flat(hi), bottom: flat(lo), touches: q };

    const top = line(H[0], H[H.length - 1]), bottom = line(L[0], L[L.length - 1]);
    const fits = (pts, f) => pts.every(s => Math.abs(s.p - f(s.i)) <= tol / 2);
    if (!fits(H, top) || !fits(L, bottom)) continue;
    const wide = top(from) - bottom(from), now = top(end) - bottom(end), n = d.length - 1;
    // the lines must close in on each other, and still be apart today
    if (wide < A * N.shapeHeight * 1.3 || now > wide * N.shapeSqueeze || top(n) - bottom(n) < A / 2) continue;
    const fall = top(from) - top(end), rise = bottom(end) - bottom(from), least = wide * 0.15;
    if (fall < -tol / 2 || rise < -tol / 2 || !inside(d, from, end, top, bottom, A)) continue; // both lines going the same way is a trend, not a triangle
    return { kind: fall < least ? 'triangle-rising' : rise < least ? 'triangle-falling' : 'triangle-even', from, end, top, bottom, touches: q };
  }
  return null;
}

/** Three peaks with the middle one highest, after a rise. Or the same upside down, after a fall. */
function headAndShoulders(d, z, A) {
  if (z.length < 5) return null;
  const q = z.slice(-5), [s1, n1, head, n2, s2] = q, sign = s1.type === 'H' ? 1 : -1, up = v => v * sign;
  const shoulder = Math.max(up(s1.p), up(s2.p)), neck = line(n1, n2), tall = up(head.p) - up(neck(head.i));
  if (s2.i - s1.i < N.shapeMin || tall < A * N.shapeHeight * 1.3 || up(head.p) - shoulder < tall * 0.15) return null;
  if (Math.abs(s1.p - s2.p) > tall * 0.35 || Math.abs(n1.p - n2.p) > tall * 0.35) return null;
  if (q.some((s, k) => k && s.i - q[k - 1].i < 3)) return null;
  const sides = (s2.i - head.i) / (head.i - s1.i);
  if (sides < 0.4 || sides > 2.5 || Math.min(up(s1.p) - up(neck(s1.i)), up(s2.p) - up(neck(s2.i))) < tall * 0.3) return null;
  // it has to end a rise (or a fall): nothing went further just before it, and it came from well below (above)
  const before = d.slice(Math.max(0, s1.i - 60), s1.i), ends = before.flatMap(b => [up(b.h), up(b.l)]);
  if (Math.max(...ends) > up(head.p) || up(s1.p) - Math.min(...ends) < tall) return null;
  const far = flat(head.p);
  return { kind: sign > 0 ? 'head-top' : 'head-bottom', from: s1.i, end: s2.i, top: sign > 0 ? far : neck, bottom: sign > 0 ? neck : far, touches: q, neck };
}

/** A long rounded dip back to the old high, then a small pause near the top. */
function cup(d, z, A) {
  const n = d.length - 1, highs = z.filter(s => s.type === 'H');
  for (const right of highs.slice(-3).reverse()) {
    if (n - right.i < 3 || n - right.i > 60) continue;
    for (const left of highs.filter(s => s.i < right.i).reverse()) {
      const w = right.i - left.i;
      if (w > N.cupLongest) break;
      if (w < N.cupShortest) continue;
      const rim = Math.max(left.p, right.p), seg = d.slice(left.i, right.i + 1);
      const low = seg.reduce((a, b, i) => b.l < seg[a].l ? i : a, 0), bot = seg[low].l, deep = Math.min(left.p, right.p) - bot;
      if (Math.abs(left.p - right.p) > deep * 0.15 || deep < A * N.shapeHeight * 1.6 || deep > rim * 0.5) continue;
      if (low < w * 0.25 || low > w * 0.75 || seg.some((b, i) => i && i < w && b.h > rim + A / 2)) continue;
      // rounded, not a spike: a good part of it is spent in the lower half
      if (seg.filter(b => b.c < bot + deep / 2).length < w * 0.4) continue;
      // follows the drawn curve closely enough to look like one
      const base = { i: left.i + low, p: bot }, arc = curve(left, base, right);
      if (seg.reduce((s, b, i) => s + Math.abs(b.c - arc(left.i + i)), 0) / seg.length > deep * 0.17) continue;
      const before = d.slice(Math.max(0, left.i - w), left.i + 1);
      if (left.p - Math.min(...before.map(b => b.l)) < deep * 0.6) continue;
      const pause = d.slice(right.i + 1), stop = pause.findIndex(b => b.c > rim + A * N.shapeBreak);
      const handle = stop < 0 ? pause : pause.slice(0, stop);
      if (handle.length < 3 || handle.length > w / 2) continue;
      const least = handle.reduce((a, b, i) => b.l < handle[a].l ? i : a, 0), dip = { i: right.i + 1 + least, p: handle[least].l };
      if (dip.p < rim - deep * 0.4 || right.p - dip.p < A) continue;
      return { kind: 'cup', from: left.i, end: right.i, top: flat(rim), bottom: flat(rim - deep * 0.4), touches: [left, base, right, dip], arc };
    }
  }
  return null;
}
/** Two half waves that meet at the lowest point. */
const curve = (a, low, b) => i => { const e = i <= low.i ? a : b, x = (i - low.i) / (e.i - low.i || 1); return low.p + (e.p - low.p) * (1 - Math.cos(Math.PI * x)) / 2; };

/** The price turned around at the same place two or three times. */
function equalTurns(d, z, A) {
  for (const count of [3, 2]) {
    const type = z[z.length - 1]?.type; if (!type) return null;
    const same = z.filter(s => s.type === type), picks = [same[same.length - 1]], sign = type === 'H' ? 1 : -1;
    // walk back to earlier turns at this price, skipping smaller ones in between
    for (let k = same.length - 2; k >= 0 && picks.length < count; k--) {
      const s = same[k], next = picks[0];
      if ((s.p - next.p) * sign > A * N.shapeLevel / 2) break; // it went further before: not the same limit
      if (Math.abs(s.p - next.p) <= A * N.shapeLevel / 2 && next.i - s.i >= N.equalApart) picks.unshift(s);
    }
    if (picks.length < count) continue;
    const from = picks[0].i, end = picks[count - 1].i;
    if (end - from > 200) continue;
    const level = sign > 0 ? Math.max(...picks.map(s => s.p)) : Math.min(...picks.map(s => s.p));
    const gaps = picks.slice(1).map((s, k) => { const b = d.slice(picks[k].i, s.i + 1); return sign > 0 ? Math.min(...b.map(x => x.l)) : Math.max(...b.map(x => x.h)); });
    const deep = gaps.map(g => (level - g) * sign);
    // far enough to be real turns, but not a separate rise and fall that happen to end at the same price
    if (spread(picks) > A * N.shapeLevel / 2 || Math.min(...deep) < A * N.shapeHeight * (count === 2 ? 1.6 : 1.2) || Math.max(...deep) > A * N.shapeHeight * 3) continue;
    const back = d.slice(Math.max(0, from - 60), from + 1), start = sign > 0 ? Math.min(...back.map(b => b.l)) : Math.max(...back.map(b => b.h));
    if ((level - start) * sign < A * N.shapeHeight * 1.2) continue;
    const far = sign > 0 ? Math.min(...gaps) : Math.max(...gaps);
    return { kind: sign > 0 ? 'equal-highs' : 'equal-lows', from, end, top: flat(sign > 0 ? level : far), bottom: flat(sign > 0 ? far : level), touches: picks };
  }
  return null;
}

/**
 * The clearest shape on this chart today, or null. At most one, so the chart stays readable.
 * @param {Bar[]} bars closed candles, oldest first
 * @returns {Shape | null}
 */
export function findShape(bars) {
  if (!bars || bars.length < 60) return null;
  const off = Math.max(0, bars.length - LOOKBACK), d = bars.slice(off), n = d.length - 1;
  const A = atrArr(d)[n];
  if (!A) return null;
  const all = swings(d, N.shapeSwing);
  for (const find of [headAndShoulders, cup, boxOrTriangle, equalTurns]) {
    // Newer turning points may have formed since the price left the shape, so look a few back too.
    for (let drop = 0; drop <= 3 && drop < all.length; drop++) {
      if (drop && find === cup) break; // it already looks back itself
      const s = find(d, drop ? all.slice(0, -drop) : all, A);
      if (!s) continue;
      const o = outcome(d, s.end, s.top, s.bottom, A);
      if (!o || (drop && o.state === 'forming') || (o.state === 'forming' && n - s.end > N.shapeStale)) continue;
      // the far side of these is where the idea ends, not a line people watch
      if (o.broke && ((s.kind === 'head-top' || s.kind === 'cup') && o.broke !== (s.kind === 'cup' ? 1 : -1) || s.kind === 'head-bottom' && o.broke < 0)) continue;
      return present(s, o, n, off);
    }
  }
  return null;
}

/** Turns a find into prices to watch and lines to draw, counted in the caller's candles. */
function present(s, o, n, off) {
  const at = p => ({ i: p.i + off, p: p.p }), run = (f, a, b) => [{ i: a, p: f(a) }, { i: b, p: f(b) }].map(at);
  const watchTop = s.kind !== 'head-top', watchBottom = s.kind !== 'head-bottom' && s.kind !== 'cup';
  let lines;
  if (s.kind === 'cup') {
    const [left, , right, dip] = s.touches, bowl = [];
    for (let i = left.i; i <= right.i; i++) bowl.push(at({ i, p: s.arc(i) }));
    lines = [[...bowl, at(dip)], run(s.top, left.i, n)];
  } else if (s.neck) lines = [s.touches.map(at), run(s.neck, s.touches[1].i, n)];
  else if (s.kind === 'equal-highs') lines = [run(s.top, s.from, n), run(s.bottom, s.from, n)];
  else if (s.kind === 'equal-lows') lines = [run(s.bottom, s.from, n), run(s.top, s.from, n)];
  else lines = [run(s.top, s.from, n), run(s.bottom, s.from, n)];
  return { kind: s.kind, state: o.state, broke: o.broke, brokeAt: o.brokeAt == null ? null : o.brokeAt + off, from: s.from + off,
    above: watchTop ? s.top(n) : null, below: watchBottom ? s.bottom(n) : null, touches: s.touches.map(at), lines };
}
