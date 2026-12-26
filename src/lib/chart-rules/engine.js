// Stockfolio chart-reading engine.
//
// Applies the rules in library.js to OHLCV candles (daily unless told otherwise) and returns findings, an overall
// chart read and a plan (invalidation, targets, reward to risk). It is technical only: the
// read is one input to a buy, sell or hold view, to be combined later with news, earnings
// and analyst ratings. Every check uses closed candles only, so nothing repaints.
//
// Plain JavaScript with no dependencies so it runs in the browser and in Node.

import { RULES, LIBRARY_VERSION } from './library.js';
import { N } from './settings.js';

/** @typedef {{ t: string, o: number, h: number, l: number, c: number, v: number }} Bar */
/** @typedef {{ rule: string, dir: -1 | 0 | 1, title: string, detail: string, at?: string, level?: number, mark?: Mark }} Finding */
/** Where a finding can be seen: the candle it happened on, by its time, and lines from one time and price to another.
 * @typedef {{ t: string | number, lines: [string | number, number, string | number, number][] }} Mark */

const W = Object.fromEntries(RULES.map(r => [r.id, r.weight]));

/* ---------- maths ---------- */
export const smaArr = (v, n) => { const o = Array(v.length).fill(null); let s = 0; for (let i = 0; i < v.length; i++) { s += v[i]; if (i >= n) s -= v[i - n]; if (i >= n - 1) o[i] = s / n; } return o; };
export function rsiArr(v, n = 14) {
  const o = Array(v.length).fill(null); let g = 0, l = 0;
  for (let i = 1; i < v.length; i++) {
    const d = v[i] - v[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (i <= n) { g += up; l += dn; if (i === n) { g /= n; l /= n; o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } }
    else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); }
  }
  return o;
}
export function atrArr(d, n = 14) {
  const tr = d.map((b, i) => i ? Math.max(b.h - b.l, Math.abs(b.h - d[i - 1].c), Math.abs(b.l - d[i - 1].c)) : b.h - b.l);
  const o = Array(d.length).fill(null); let a = null;
  for (let i = 0; i < d.length; i++) { if (i === n - 1) a = tr.slice(0, n).reduce((x, y) => x + y) / n; else if (i >= n) a = (a * (n - 1) + tr[i]) / n; o[i] = a; }
  return o;
}
const body = b => Math.abs(b.c - b.o);
const up = b => b.c > b.o, down = b => b.c < b.o;

/**
 * Swing points (rule swing-points): a bar whose low (high) is below (above) the `k` bars on
 * each side, by wick. The lesson uses k = 1 (three candles); on daily candles k = 2 filters
 * noise. A swing is only known once the k bars after it have closed (`confirmed` index).
 * Consecutive swings of the same kind are merged so highs and lows alternate (the zigzag).
 */
export function swings(d, k = N.swingSide) {
  const raw = [];
  for (let i = k; i < d.length - k; i++) {
    let hi = true, lo = true;
    for (let j = 1; j <= k; j++) {
      if (!(d[i].h > d[i - j].h && d[i].h >= d[i + j].h)) hi = false;
      if (!(d[i].l < d[i - j].l && d[i].l <= d[i + j].l)) lo = false;
    }
    if (hi) raw.push({ type: 'H', i, p: d[i].h, confirmed: i + k });
    if (lo) raw.push({ type: 'L', i, p: d[i].l, confirmed: i + k });
  }
  const z = [];
  for (const s of raw) {
    const last = z[z.length - 1];
    if (last && last.type === s.type) {
      if ((s.type === 'H' && s.p >= last.p) || (s.type === 'L' && s.p <= last.p)) z[z.length - 1] = s;
    } else z.push(s);
  }
  return z;
}

/** Trend from the last two swing highs and lows (rule trend-by-swings). */
export function trendOf(z) {
  const H = z.filter(s => s.type === 'H').slice(-2), L = z.filter(s => s.type === 'L').slice(-2);
  if (H.length < 2 || L.length < 2) return 'range';
  const hh = H[1].p > H[0].p, hl = L[1].p > L[0].p;
  if (hh && hl) return 'up';
  if (!hh && !hl) return 'down';
  return 'range';
}

/** Weekly candles from daily ones, for the bigger frame (rule top-down). */
export function toWeekly(d) {
  const out = [];
  for (const b of d) {
    const dt = new Date(b.t + 'T12:00:00Z'), dow = (dt.getUTCDay() + 6) % 7;
    const wk = new Date(dt.getTime() - dow * 864e5).toISOString().slice(0, 10);
    const w = out[out.length - 1];
    if (w && w.t === wk) { w.h = Math.max(w.h, b.h); w.l = Math.min(w.l, b.l); w.c = b.c; w.v += b.v; }
    else out.push({ t: wk, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v });
  }
  return out;
}

/** Is bars[i..i+2] a displacement leg in direction dir (rule displacement)? */
export function displacementAt(d, i, dir) {
  if (i < 10 || i >= d.length) return false;
  const avg = d.slice(i - 10, i).reduce((s, b) => s + body(b), 0) / 10 || 1e-9;
  const b = d[i], rng = b.h - b.l || 1e-9;
  const isDir = dir > 0 ? up(b) : down(b);
  const nearExtreme = dir > 0 ? (b.h - b.c) / rng <= N.forceClose : (b.c - b.l) / rng <= N.forceClose;
  if (!isDir || body(b) < N.forceBody * avg || !nearExtreme) return false;
  // follow-through: the next closed candle continues and the move is not taken back
  const n = d[i + 1];
  if (!n) return 'pending';
  const follows = dir > 0 ? n.c > b.c * 0.999 || (up(n) && n.l > b.o) : n.c < b.c * 1.001 || (down(n) && n.h < b.o);
  const takenBack = dir > 0 ? Math.min(...d.slice(i + 1, i + 4).map(x => x.c)) < b.o : Math.max(...d.slice(i + 1, i + 4).map(x => x.c)) > b.o;
  return follows && !takenBack;
}

/**
 * Structure breaks over the whole history: each time a body closes beyond the latest
 * confirmed swing (rule break-of-structure). Each break is classified as a change of
 * character (against the prior trend) and as a market structure shift when a sweep came
 * first and the break came with displacement (rule choch-vs-mss).
 */
export function structureBreaks(d, z) {
  const out = [];
  let lastH = null, lastL = null, si = 0, trend = 0;
  const usedH = new Set(), usedL = new Set();
  for (let i = 1; i < d.length; i++) {
    while (si < z.length && z[si].confirmed <= i - 1) { if (z[si].type === 'H') lastH = z[si]; else lastL = z[si]; si++; }
    const b = d[i];
    if (lastH && !usedH.has(lastH.i) && b.c > lastH.p && d[i - 1].c <= lastH.p) {
      usedH.add(lastH.i);
      const leg = lastL && lastL.i < i ? lastL : null;
      const swept = leg ? sweptBefore(d, z, leg, -1) : false;
      const disp = [i, i - 1, i - 2].some(j => displacementAt(d, j, 1) === true);
      out.push({ dir: 1, i, level: lastH.p, from: lastH, leg, choch: trend < 0, mss: trend <= 0 && swept && disp, swept, disp });
      trend = 1;
    }
    if (lastL && !usedL.has(lastL.i) && b.c < lastL.p && d[i - 1].c >= lastL.p) {
      usedL.add(lastL.i);
      const leg = lastH && lastH.i < i ? lastH : null;
      const swept = leg ? sweptBefore(d, z, leg, 1) : false;
      const disp = [i, i - 1, i - 2].some(j => displacementAt(d, j, -1) === true);
      out.push({ dir: -1, i, level: lastL.p, from: lastL, leg, choch: trend > 0, mss: trend >= 0 && swept && disp, swept, disp });
      trend = -1;
    }
  }
  return out;
}

/** Did the swing `s` take out an earlier swing of the same kind and close back (a sweep)? */
function sweptBefore(d, z, s, side) {
  const prev = z.filter(x => x.type === s.type && x.i < s.i).slice(-3);
  const b = d[s.i];
  return prev.some(p => side > 0 ? b.h > p.p && b.c < p.p : b.l < p.p && b.c > p.p);
}

/** The last down-close (or up-close) candle or run of them at or before index i. */
export function lastOpposite(d, i, dir, maxRange = Infinity) {
  let j = i;
  const opp = dir > 0 ? down : up;
  while (j > 0 && !opp(d[j]) && i - j < 6) j--;
  if (!opp(d[j])) return null;
  let k = j;
  while (k > 0 && opp(d[k - 1]) && j - k < 3) k--;
  // a run that spans more than a couple of average ranges is a whole leg, not a block:
  // fall back to the single last candle
  let run = d.slice(k, j + 1);
  if (Math.max(...run.map(b => b.h)) - Math.min(...run.map(b => b.l)) > maxRange) { k = j; run = [d[j]]; }
  return { from: k, to: j, lo: Math.min(...run.map(b => b.l)), hi: Math.max(...run.map(b => b.h)) };
}

/** Status of a zone after it formed: untested, held, failed (by closes). */
export function zoneStatus(d, zone, dir, start) {
  let touched = false;
  for (let i = start; i < d.length; i++) {
    const b = d[i];
    if (dir > 0) { if (b.c < zone.lo) return { status: 'failed', i }; if (b.l <= zone.hi) touched = true; }
    else { if (b.c > zone.hi) return { status: 'failed', i }; if (b.h >= zone.lo) touched = true; }
  }
  return { status: touched ? 'held' : 'untested' };
}

/**
 * Read a chart.
 * @param {Bar[]} d candles, oldest first, closed candles only
 * @param {{ fmt?: (n: number) => string, market?: Bar[], marketName?: string, bigger?: Bar[] | null, names?: { main: string, bigger: string }, volume?: boolean }} [opts]
 *   market   daily candles of the index, whatever `d` is
 *   bigger   candles of the chart above `d`; weekly candles built from `d` when left out
 *   names    what to call the two charts in the text, in lower case
 *   volume   false when volume cannot be compared from candle to candle: within the day most
 *            trading is at the open and the close, so a busy candle there says little
 */
export function readChart(d, opts = {}) {
  const fmt = opts.fmt || (n => n.toFixed(2));
  const names = opts.names || { main: 'daily', bigger: 'weekly' }, volume = opts.volume !== false;
  const F = [];
  const add = (rule, dir, title, detail, extra = {}) => F.push({ rule, dir, title, detail, ...extra });
  if (!d || d.length < 60) return { version: LIBRARY_VERSION, findings: [], score: 0, stance: 'Not enough history', bias: 0, plan: null };

  const n = d.length - 1, last = d[n], c = last.c;
  // intraday times are seconds, already in exchange time
  const date = i => typeof d[i].t === 'number' ? new Date(d[i].t * 1000).toISOString().slice(0, 16).replace('T', ' ') : d[i].t;
  const atr = atrArr(d), A = atr[n] || (last.h - last.l);
  const z = swings(d);
  const H = z.filter(s => s.type === 'H'), L = z.filter(s => s.type === 'L');
  const lastH = H[H.length - 1], lastL = L[L.length - 1];
  /** @returns {{ mark: Mark }} candle i, and lines as [from candle, price, to candle, price] */
  const mark = (i, ...lines) => ({ mark: { t: d[i].t, lines: lines.filter(l => l[2] > l[0]).map(([a, p, b, q]) => [d[a].t, p, d[b].t, q]) } });
  const between = (a, b) => [a.i, a.p, b.i, b.p]; // a line between two swings
  const area = (zn, to) => [[zn.from, zn.lo, to, zn.lo], [zn.from, zn.hi, to, zn.hi]];
  const since = test => { let i = n; while (i > 0 && test(d[i - 1])) i--; return i; }; // the first of the candles up to now that pass

  /* trend and protected level */
  const trend = trendOf(z);
  let protectedLvl = null;
  const steps = () => mark(Math.max(lastH.i, lastL.i), between(H[H.length - 2], lastH), between(L[L.length - 2], lastL));
  if (trend === 'up') {
    protectedLvl = [...L].reverse().find(s => s.i < lastH.i) || lastL;
    add('trend-by-swings', 1, 'Uptrend by swings', `Higher highs and higher lows. The last swing high is ${fmt(lastH.p)} (${date(lastH.i)}).`, steps());
  } else if (trend === 'down') {
    protectedLvl = [...H].reverse().find(s => s.i < lastL.i) || lastH;
    add('trend-by-swings', -1, 'Downtrend by swings', `Lower highs and lower lows. The last swing low is ${fmt(lastL.p)} (${date(lastL.i)}).`, steps());
  } else {
    add('trend-by-swings', 0, 'No trend: a range', `Swings are mixed. Range roughly ${fmt(Math.min(lastL.p, lastH.p))} to ${fmt(Math.max(lastL.p, lastH.p))}.`);
  }
  let effTrend = trend;
  if (protectedLvl) {
    const isLow = protectedLvl.type === 'L';
    const broken = isLow ? c < protectedLvl.p : c > protectedLvl.p;
    if (broken) { effTrend = 'range'; F[F.length - 1].dir = 0; F[F.length - 1].detail += ' Since then the protected level has broken.'; }
    add('protected-level', broken ? (isLow ? -1 : 1) : 0, `Protected ${isLow ? 'low' : 'high'} ${broken ? 'broken' : 'intact'}`,
      `${isLow ? 'Low' : 'High'} at ${fmt(protectedLvl.p)} (${date(protectedLvl.i)}). ${broken ? 'Closed beyond it: the trend read is invalidated.' : `A close ${isLow ? 'below' : 'above'} it would end this trend.`}`,
      { level: protectedLvl.p, ...(broken ? mark(since(b => isLow ? b.c < protectedLvl.p : b.c > protectedLvl.p), [protectedLvl.i, protectedLvl.p, n, protectedLvl.p]) : {}) });
  }

  /* structure breaks, CHoCH and MSS */
  const brks = structureBreaks(d, z);
  const lb = brks[brks.length - 1];
  if (lb && n - lb.i <= N.breakRecent) {
    const kind = lb.mss ? 'Market structure shift' : lb.choch ? 'Change of character' : 'Break of structure';
    const rule = lb.mss || lb.choch ? 'choch-vs-mss' : 'break-of-structure';
    const why = lb.mss ? 'a sweep came first and the break had force' : lb.choch ? `against the prior trend, but ${!lb.swept ? 'no sweep before it' : 'without displacement'}, so it is a warning, not a shift` : 'continuing the prior structure';
    add(rule, lb.dir, `${kind} ${lb.dir > 0 ? 'up' : 'down'}`, `Closed ${lb.dir > 0 ? 'above' : 'below'} ${fmt(lb.level)} on ${date(lb.i)}: ${why}.`, { at: date(lb.i), level: lb.level, ...mark(lb.i, [lb.from.i, lb.level, lb.i, lb.level]) });
  }

  /* liquidity pools and sweeps */
  const untakenAbove = H.filter(s => s.p > c && !d.slice(s.i + 1).some(b => b.h > s.p)).sort((a, b) => a.p - b.p);
  const untakenBelow = L.filter(s => s.p < c && !d.slice(s.i + 1).some(b => b.l < s.p)).sort((a, b) => b.p - a.p);
  const tol = A * N.equalLevels;
  const eq = (arr) => { for (let a = 0; a < arr.length; a++) for (let b = a + 1; b < arr.length; b++) if (Math.abs(arr[a].p - arr[b].p) <= tol) return [arr[a], arr[b]]; return null; };
  const eqH = eq(untakenAbove.slice(0, 6)), eqL = eq(untakenBelow.slice(0, 6));
  if (untakenAbove.length || untakenBelow.length) {
    const parts = [];
    if (untakenAbove[0]) parts.push(`buy-side above ${fmt(untakenAbove[0].p)}${eqH ? ` (equal highs near ${fmt(eqH[0].p)})` : ''}`);
    if (untakenBelow[0]) parts.push(`sell-side below ${fmt(untakenBelow[0].p)}${eqL ? ` (equal lows near ${fmt(eqL[0].p)})` : ''}`);
    add('liquidity-pools', 0, 'Nearest liquidity', `Untouched pools: ${parts.join('; ')}. They do not point either way.`);
  }
  // sweeps in the last 10 candles: wick through a prior swing, close back
  for (let i = n; i > Math.max(0, n - N.sweepRecent); i--) {
    const b = d[i];
    const hs = H.filter(s => s.confirmed < i && s.i > i - N.sweepLevelAge && b.h > s.p && b.c < s.p && !d.slice(s.i + 1, i).some(x => x.h > s.p));
    const ls = L.filter(s => s.confirmed < i && s.i > i - N.sweepLevelAge && b.l < s.p && b.c > s.p && !d.slice(s.i + 1, i).some(x => x.l < s.p));
    if (hs.length) { const s = hs[hs.length - 1]; add('liquidity-sweep', -1, 'Buy-side swept', `On ${date(i)} price traded above the ${fmt(s.p)} high and closed back below it: a sweep, not a breakout.`, { at: date(i), level: s.p, ...mark(i, [s.i, s.p, i, s.p]) }); break; }
    if (ls.length) { const s = ls[ls.length - 1]; add('liquidity-sweep', 1, 'Sell-side swept', `On ${date(i)} price traded below the ${fmt(s.p)} low and closed back above it: a sweep, not a breakdown.`, { at: date(i), level: s.p, ...mark(i, [s.i, s.p, i, s.p]) }); break; }
  }

  /* displacement and the big-candle trap (last 10 candles) */
  for (let i = n; i > n - N.forceRecent; i--) {
    const u = displacementAt(d, i, 1), dn = displacementAt(d, i, -1);
    if (u === true || dn === true) { add('displacement', u === true ? 1 : -1, `Displacement ${u === true ? 'up' : 'down'}`, `${date(i)}: bodies over twice the recent average, closing near the ${u === true ? 'high' : 'low'}, with follow-through.`, { at: date(i), ...mark(i) }); break; }
    if (u === 'pending' || dn === 'pending') { add('displacement', 0, 'Strong candle, follow-through not yet known', `The latest candle passes size and close tests; the next candle decides.`, { at: date(i) }); break; }
  }
  {
    const avg = d.slice(n - 14, n - 4).reduce((s, b) => s + body(b), 0) / 10 || 1e-9;
    for (let i = n - 1; i >= n - 4; i--) {
      const b = d[i], rng = b.h - b.l || 1e-9;
      if (body(b) < N.trapBody * avg) continue;
      const wickAgainst = up(b) ? (b.h - b.c) / rng : (b.c - b.l) / rng;
      const next = d[i + 1], retrace = up(b) ? (b.c - next.c) / body(b) : (next.c - b.c) / body(b);
      if (wickAgainst > N.trapWick || retrace > N.trapBack) {
        add('big-candle-trap', up(b) ? -1 : 1, 'Big candle, not displacement', `${date(i)} was much bigger than the candles before it but ${wickAgainst > N.trapWick ? 'closed far from its extreme' : 'the next candle went straight back into it'}.`, { at: date(i), ...mark(i) });
        break;
      }
    }
  }

  /* volume fade and RSI divergence at the last two swing highs / lows */
  const rsi = rsiArr(d.map(b => b.c));
  const volAt = i => { const s = d.slice(Math.max(0, i - 4), i + 1); return s.reduce((x, b) => x + b.v, 0) / s.length; };
  const [h1, h2] = H.slice(-2), [l1, l2] = L.slice(-2);
  if (h1 && h2 && h2.p > h1.p && n - h2.i <= Math.max(N.fadeRecent, N.divergenceRecent)) {
    if (volume && n - h2.i <= N.fadeRecent && d[h2.i].v && volAt(h2.i) < N.fadeVolume * volAt(h1.i)) add('volume-fade', -1, 'New high on fading volume', `The ${fmt(h2.p)} high (${date(h2.i)}) came on about ${Math.round((1 - volAt(h2.i) / volAt(h1.i)) * 100)}% less volume than the ${fmt(h1.p)} high. Context, not proof.`, mark(h2.i, between(h1, h2)));
    if (n - h2.i <= N.divergenceRecent && rsi[h2.i] != null && rsi[h1.i] != null && rsi[h2.i] < rsi[h1.i] - N.divergencePoints) add('momentum-divergence', -1, 'Bearish divergence', `Price made a higher high at ${fmt(h2.p)} but RSI made a lower high (${rsi[h2.i].toFixed(0)} vs ${rsi[h1.i].toFixed(0)}). Counts only after a close below the last higher low${l2 ? ` (${fmt(l2.p)})` : ''}.`, mark(h2.i, between(h1, h2)));
  }
  if (l1 && l2 && l2.p < l1.p && n - l2.i <= N.divergenceRecent && rsi[l2.i] != null && rsi[l1.i] != null && rsi[l2.i] > rsi[l1.i] + N.divergencePoints)
    add('momentum-divergence', 1, 'Bullish divergence', `Price made a lower low at ${fmt(l2.p)} but RSI made a higher low (${rsi[l2.i].toFixed(0)} vs ${rsi[l1.i].toFixed(0)}). Counts only after a close above the last lower high${h2 ? ` (${fmt(h2.p)})` : ''}.`, mark(l2.i, between(l1, l2)));

  /* candle delta proxy on the latest candle */
  {
    const clv = b => (b.h === b.l ? 0 : ((b.c - b.l) - (b.h - b.c)) / (b.h - b.l));
    const avgV = d.slice(n - 20, n).reduce((s, b) => s + b.v, 0) / 20;
    if (last.v && up(last) && body(last) > 1.5 * (d.slice(n - 10, n).reduce((s, b) => s + body(b), 0) / 10) && clv(last) < 0.2)
      add('candle-delta', -1, 'Green candle, weak close', 'The latest candle is green and large but closed in the lower part of its range: a stand-in for selling inside the candle.', mark(n));
    else if (volume && last.v && up(last) && clv(last) > 0.6 && last.v > N.strongVolume * avgV)
      add('candle-delta', 1, 'Green candle backed by volume', 'Closed near its high on volume about ' + Math.round(last.v / avgV * 100 - 100) + '% above the average of the 20 before.', mark(n));
  }

  /* zones from the latest breaks: order block, breaker, mitigation */
  const zones = [];
  for (const br of brks.slice(-4)) {
    if (!br.leg) continue;
    // order block: last opposite candle(s) at the start of the leg that broke structure
    const ob = lastOpposite(d, br.leg.i, br.dir, N.zoneSize * (atr[br.leg.i] || A));
    if (ob) {
      const st = zoneStatus(d, ob, br.dir, br.i + 1);
      zones.push({ kind: 'order-block', dir: br.dir, ...ob, ...st, formed: br.i });
    }
    // breaker / mitigation: a high, a low, a second high, then a close below the low (bearish)
    if (br.dir < 0) {
      const low = br.from, highs = H.filter(s => s.i < br.i);
      const hAfter = highs.filter(s => s.i > low.i).pop(), hBefore = highs.filter(s => s.i < low.i).pop();
      if (hAfter && hBefore) {
        const blk = lastOpposite(d, low.i, 1, N.zoneSize * (atr[low.i] || A));
        if (blk) zones.push({ kind: hAfter.p > hBefore.p ? 'breaker-block' : 'mitigation-block', dir: -1, ...blk, ...zoneStatus(d, blk, -1, br.i + 1), formed: br.i });
      }
    } else {
      const hi = br.from, lows = L.filter(s => s.i < br.i);
      const lAfter = lows.filter(s => s.i > hi.i).pop(), lBefore = lows.filter(s => s.i < hi.i).pop();
      if (lAfter && lBefore) {
        const blk = lastOpposite(d, hi.i, -1, N.zoneSize * (atr[hi.i] || A));
        if (blk) zones.push({ kind: lAfter.p < lBefore.p ? 'breaker-block' : 'mitigation-block', dir: 1, ...blk, ...zoneStatus(d, blk, 1, br.i + 1), formed: br.i });
      }
    }
  }
  // the same candles can qualify twice (an order block that later becomes a breaker): keep the newest reading
  for (let a = zones.length - 1; a >= 0; a--) if (zones.slice(a + 1).some(y => y.from === zones[a].from && y.to === zones[a].to)) zones.splice(a, 1);
  const live = zones.filter(zn => zn.status !== 'failed').sort((a, b) => Math.abs((a.lo + a.hi) / 2 - c) - Math.abs((b.lo + b.hi) / 2 - c));
  const zoneNames = { 'order-block': 'order block', 'breaker-block': 'breaker', 'mitigation-block': 'mitigation block' };
  for (const zn of live.slice(0, 2)) {
    const inside = c >= zn.lo && c <= zn.hi;
    const where = inside ? 'Price is inside it now' : zn.status === 'held' ? 'Retested and held' : 'Not retested yet';
    // a zone counts as evidence while price is in it or has just reacted from it
    const near = zn.dir > 0 ? c - zn.hi <= A : zn.lo - c <= A;
    const recent = d.slice(n - 9).some(b => b.l <= zn.hi && b.h >= zn.lo);
    add(zn.kind, inside || (zn.status === 'held' && near && recent) ? zn.dir : 0, `${zn.dir > 0 ? 'Bullish' : 'Bearish'} ${zoneNames[zn.kind]} ${fmt(zn.lo)} to ${fmt(zn.hi)}`,
      `From ${date(zn.from)}. ${where}. Fails on a close ${zn.dir > 0 ? 'below ' + fmt(zn.lo) : 'above ' + fmt(zn.hi)}.`, { level: zn.dir > 0 ? zn.lo : zn.hi, ...mark(Math.max(zn.to, d.findLastIndex(b => b.l <= zn.hi && b.h >= zn.lo)), ...area(zn, n)) });
  }
  const failed = zones.filter(zn => zn.status === 'failed' && n - zn.i <= 10).pop();
  if (failed) add(failed.kind, -failed.dir, `${zoneNames[failed.kind][0].toUpperCase() + zoneNames[failed.kind].slice(1)} failed`, `A close through ${fmt(failed.dir > 0 ? failed.lo : failed.hi)} on ${date(failed.i)} invalidated it.`, mark(failed.i, ...area(failed, failed.i)));

  /* fair value gaps in the last 30 candles that are still open */
  const gaps = [];
  for (let i = Math.max(2, n - N.healthGapRecent); i <= n; i++) {
    if (d[i - 2].h < d[i].l) { const g = { dir: 1, lo: d[i - 2].h, hi: d[i].l, i }; if (!d.slice(i + 1).some(b => b.l <= g.lo)) gaps.push(g); }
    if (d[i - 2].l > d[i].h) { const g = { dir: -1, lo: d[i].h, hi: d[i - 2].l, i }; if (!d.slice(i + 1).some(b => b.h >= g.hi)) gaps.push(g); }
  }
  const gap = gaps.sort((a, b) => Math.abs(a.hi - c) - Math.abs(b.hi - c))[0];
  if (gap && (gap.hi - gap.lo) > A * N.healthGapMin) add('fair-value-gap', 0, `Open ${gap.dir > 0 ? 'bullish' : 'bearish'} gap ${fmt(gap.lo)} to ${fmt(gap.hi)}`, `Left on ${date(gap.i - 1)}. Price often returns into gaps; a close through its far side fails it.`);

  /* retest of the latest break (rules retest and breakout-is-a-question) */
  if (lb && n - lb.i <= N.breakRecent) {
    const after = d.slice(lb.i + 1);
    const touched = after.some(b => lb.dir > 0 ? b.l <= lb.level + A * 0.25 : b.h >= lb.level - A * 0.25);
    const closesBack = after.filter(b => lb.dir > 0 ? b.c < lb.level : b.c > lb.level).length;
    const nowBeyond = lb.dir > 0 ? c > lb.level : c < lb.level;
    let title, dir = 0;
    if (!after.length || !touched) { title = 'Break not retested yet'; }
    else if (!nowBeyond) { title = 'Retest failed'; dir = -lb.dir; }
    else if (closesBack) { title = 'Retest undecided'; }
    else { title = 'Retest held'; dir = lb.dir; }
    add(touched ? 'retest' : 'breakout-is-a-question', dir, title,
      `${fmt(lb.level)} broke ${lb.dir > 0 ? 'up' : 'down'} on ${date(lb.i)}. ${!touched ? 'A breakout is a question until the old level is tested and holds.' : dir === lb.dir ? 'Price returned and closed back on the breakout side.' : dir ? 'A close back through the level: the break did not hold.' : 'Closes on both sides so far.'}`,
      dir ? mark(dir === lb.dir ? d.findLastIndex((b, i) => i > lb.i && (dir > 0 ? b.l <= lb.level + A * 0.25 : b.h >= lb.level - A * 0.25)) : since(b => lb.dir > 0 ? b.c <= lb.level : b.c >= lb.level), [lb.from.i, lb.level, n, lb.level]) : {});
  }

  /* premium / discount in the last swing range */
  if (lastH && lastL) {
    const top = Math.max(lastH.p, lastL.p), bot = Math.min(lastH.p, lastL.p), mid = (top + bot) / 2;
    const pos = (c - bot) / (top - bot || 1);
    const zone = c < mid ? 'discount' : 'premium';
    const dir = effTrend === 'up' && zone === 'discount' ? 1 : effTrend === 'down' && zone === 'premium' ? -1 : 0;
    add('premium-discount', dir, `In ${zone}`, `Close sits ${Math.round(Math.max(0, Math.min(1, pos)) * 100)}% of the way up the ${fmt(bot)} to ${fmt(top)} swing (middle ${fmt(mid)}).${dir ? ` That is the ${dir > 0 ? 'cheaper' : 'pricier'} half, with the trend going ${dir > 0 ? 'up' : 'down'}.` : ''}`, dir ? mark(n, [Math.min(lastH.i, lastL.i), mid, n, mid]) : {});
  }

  /* double top / double bottom: shown, but they never count. In our test on 164 stocks (1995 to 2026)
     neither had an edge, and stocks did slightly worse than others after a double bottom. */
  if (h1 && h2 && Math.abs(h2.p - h1.p) / h1.p < N.twinDistance && h2.i - h1.i >= N.twinGap && n - h2.i <= N.twinRecent) {
    const neck = Math.min(...d.slice(h1.i, h2.i + 1).map(b => b.l));
    const broke = d.slice(h2.i + 1).findIndex(b => b.c < neck);
    add('double-top', 0, broke >= 0 ? (c < neck ? 'Double top confirmed' : 'Double top neckline reclaimed') : 'Possible double top',
      `Highs ${fmt(h1.p)} and ${fmt(h2.p)}, neckline ${fmt(neck)}. ${broke >= 0 ? (c < neck ? 'Closed below the neckline.' : 'Closed back above the neckline: the idea is invalid.') : 'Nothing is confirmed until a close below the neckline.'}`, { level: neck });
  }
  if (l1 && l2 && Math.abs(l2.p - l1.p) / l1.p < N.twinDistance && l2.i - l1.i >= N.twinGap && n - l2.i <= N.twinRecent) {
    const neck = Math.max(...d.slice(l1.i, l2.i + 1).map(b => b.h));
    const broke = d.slice(l2.i + 1).findIndex(b => b.c > neck);
    add('double-bottom', 0, broke >= 0 ? (c > neck ? 'Double bottom completed' : 'Double bottom neckline lost') : 'Possible double bottom',
      `Lows ${fmt(l1.p)} and ${fmt(l2.p)}, neckline ${fmt(neck)}. ${broke >= 0 ? (c > neck ? 'Closed above the neckline.' : 'Back below the neckline.') : 'Still a bounce until a close above the neckline.'} Lowest point: ${fmt(Math.min(l1.p, l2.p))}.`, { level: neck });
  }

  /* top-down: the bigger chart */
  const wk = opts.bigger || toWeekly(d), wz = swings(wk, N.swingSideShort), wTrend = trendOf(wz);
  const wDir = wTrend === 'up' ? 1 : wTrend === 'down' ? -1 : 0, dDir = effTrend === 'up' ? 1 : effTrend === 'down' ? -1 : 0;
  const tw = { up: 'uptrend', down: 'downtrend', range: 'range' };
  const Big = names.bigger[0].toUpperCase() + names.bigger.slice(1);
  add('top-down', wDir, `${Big}: ${tw[wTrend]}`,
    wDir && dDir && wDir !== dDir ? `The ${names.main} ${tw[effTrend]} runs against the ${names.bigger} ${tw[wTrend]}, so the ${names.main} move counts as a pullback until a ${names.bigger} close says otherwise.`
      : wDir && wDir === dDir ? `${Big} and ${names.main} agree.`
      : wDir ? `The ${names.main} chart is ranging inside a ${names.bigger} ${tw[wTrend]}; the ${names.bigger} direction carries more weight.`
      : `The ${names.bigger} chart is ranging; it gives no direction.`);

  /* news-sized candle */
  if (n > 1 && (last.h - last.l > N.newsRange * (atr[n - 1] || A) || Math.abs(last.o - d[n - 1].c) > N.newsGap * (atr[n - 1] || A)))
    add('news-candle', 0, 'News-sized candle', 'The latest candle is several times the usual range or gapped hard. The chart says little until new highs and lows form.');

  /* market regime from the index */
  if (opts.market && opts.market.length > N.marketAverage) {
    const m = opts.market, mc = m[m.length - 1].c, m200 = smaArr(m.map(b => b.c), N.marketAverage)[m.length - 1];
    const mhi = Math.max(...m.slice(-252).map(b => b.h)), dd = mc / mhi - 1;
    const name = opts.marketName || 'The market';
    if (mc < m200 || dd < -N.marketDrop) add('regime-sizing', -1, 'Defensive market', `${name} is ${mc < m200 ? `below its ${N.marketAverage}-day average` : ''}${mc < m200 && dd < -N.marketDrop ? ' and ' : ''}${dd < -N.marketDrop ? `${Math.round(-dd * 100)}% off its high` : ''}. A weak market drags most stocks down with it.`);
    else add('regime-sizing', 1, 'Supportive market', `${name} is above its ${N.marketAverage}-day average and within ${Math.round(-dd * 100)}% of its high.`);
  }

  /* plan: invalidation, targets, reward to risk */
  const score = F.reduce((s, f) => s + f.dir * (W[f.rule] || 1), 0);
  const bias = score >= N.healthScore ? 1 : score <= -N.healthScore ? -1 : 0;
  let plan = null;
  if (bias) {
    const zoneLv = live.filter(zn => zn.dir === bias).map(zn => bias > 0 ? zn.lo : zn.hi).filter(p => bias > 0 ? p < c : p > c);
    const structLv = bias > 0 ? untakenBelow.map(s => s.p) : untakenAbove.map(s => s.p);
    const cands = [...zoneLv, ...(protectedLvl && (bias > 0 ? protectedLvl.p < c : protectedLvl.p > c) ? [protectedLvl.p] : []), ...structLv.slice(0, 1)];
    const inval = cands.length ? (bias > 0 ? Math.max(...cands) : Math.min(...cands)) : null;
    const targets = (bias > 0 ? untakenAbove : untakenBelow).map(s => s.p).slice(0, 2);
    if (inval != null) {
      const risk = Math.abs(c - inval), rr = targets[0] != null ? Math.abs(targets[0] - c) / (risk || 1e-9) : null;
      plan = { side: bias, invalidation: inval, targets, rr };
      add('invalidation-first', 0, 'Invalidation', `This read is wrong on a ${names.main} close ${bias > 0 ? 'below' : 'above'} ${fmt(inval)} (${(risk / c * 100).toFixed(1)}% away).`, { level: inval });
      if (rr != null) add('reward-to-risk', 0, rr >= N.minReward ? `Reward to risk ${rr.toFixed(1)} to 1` : `Reward to risk only ${rr.toFixed(1)} to 1`,
        `Next pool ${fmt(targets[0])}${targets[1] != null ? `, then ${fmt(targets[1])}` : ''}. ${rr >= N.minReward ? 'Meets the two-to-one rule.' : 'Below two to one.'}`);
      else add('reward-to-risk', 0, 'No clear target', `No untouched pool ${bias > 0 ? 'above' : 'below'} price in the loaded history (${bias > 0 ? 'at highs' : 'at lows'}).`);
    }
  }

  const stance = bias > 0 ? 'Constructive' : bias < 0 ? 'Cautious' : 'Mixed';
  return { version: LIBRARY_VERSION, findings: F, score, bias, stance, plan, trend: effTrend, weeklyTrend: wTrend };
}
