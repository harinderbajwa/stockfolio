// Stockfolio time frame ladder: trading roles, multi-time-frame reads and trade signals.
//
// Learned from the second batch of charting videos (b01..b53, Dec 2026). Every trading
// style reads three charts, each with one job (b30, b32, b38):
//   bias    the big chart: where price is heading and the levels that matter
//   setup   the middle chart: the direction and the zone to trade from
//   trigger the small chart: the moment, a break of structure in the bias direction
// The user picks a trading role (day, short, medium, long term) and can switch at any time.
// Everything here uses closed candles only, so nothing repaints.
//
// Bars are { t, o, h, l, c, v }. Daily and slower bars carry t as 'YYYY-MM-DD'; intraday
// bars carry t as seconds since 1970 in exchange local time (so a chart drawn in UTC shows
// New York hours).

import { readChart, swings, trendOf, toWeekly, atrArr, structureBreaks, lastOpposite, smaArr } from './engine.js';
import { N } from './settings.js';

export const LADDER_VERSION = 1;

/** Time frames the ladder uses. `src` is the data each one is built from. */
export const TIMEFRAMES = {
  '5m': { label: '5 minute', short: '5m', src: '5m', intraday: true },
  '15m': { label: '15 minute', short: '15m', src: '15m', intraday: true },
  '1h': { label: '1 hour', short: '1H', src: '1h', intraday: true },
  '4h': { label: '4 hour', short: '4H', src: '1h', intraday: true },
  '1d': { label: 'Daily', short: 'D', src: '1d' },
  '1w': { label: 'Weekly', short: 'W', src: '1d' },
  '1mo': { label: 'Monthly', short: 'M', src: '1d' },
};

/** Trading roles and their ladders (doc "Trader types and time frames"). */
export const ROLES = [
  { id: 'day', name: 'Day trader', holds: 'Minutes to hours, flat by the close', bias: '1h', setup: '15m', trigger: '5m' },
  { id: 'short', name: 'Short term', holds: '2 days to 3 weeks (swing)', bias: '1d', setup: '4h', trigger: '1h' },
  { id: 'medium', name: 'Medium term', holds: '1 to 6 months (position)', bias: '1w', setup: '1d', trigger: '4h' },
  { id: 'long', name: 'Long term', holds: '6 months and more (investor)', bias: '1mo', setup: '1w', trigger: '1d' },
];
export const roleById = Object.fromEntries(ROLES.map(r => [r.id, r]));

/* ---------- building time frames ---------- */

/** Monthly candles from daily ones. */
export function toMonthly(d) {
  const out = [];
  for (const b of d) {
    const m = b.t.slice(0, 7) + '-01', w = out[out.length - 1];
    if (w && w.t === m) { w.h = Math.max(w.h, b.h); w.l = Math.min(w.l, b.l); w.c = b.c; w.v += b.v; }
    else out.push({ t: m, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v });
  }
  return out;
}

/** 4 hour candles from 1 hour ones: the first four hours of each session, then the rest. */
export function to4h(d) {
  const out = []; let day = null, k = 0;
  for (const b of d) {
    const dd = Math.floor(b.t / 86400);
    if (dd !== day) { day = dd; k = 0; }
    const part = k++ < 4 ? 0 : 1, key = dd * 2 + part, w = out[out.length - 1];
    if (w && w._k === key) { w.h = Math.max(w.h, b.h); w.l = Math.min(w.l, b.l); w.c = b.c; w.v += b.v; }
    else out.push({ t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, _k: key });
  }
  for (const b of out) delete b._k;
  return out;
}

/** Bars for time frame `tf` from source data keyed by source interval ('1d', '1h', '15m', '5m'). */
export function barsFor(tf, src) {
  const def = TIMEFRAMES[tf]; if (!def) return null;
  const base = src[def.src]; if (!base || !base.length) return null;
  if (tf === '1w') return toWeekly(base);
  if (tf === '1mo') return toMonthly(base);
  if (tf === '4h') return to4h(base);
  return base;
}

/**
 * The health check (readChart in engine.js) for a holding time. It reads that holding time's main
 * view, with the big picture chart above it, so it looks at the same charts as the signal.
 * @param {{ id: string, setup: string, bias: string }} role
 * @param {Record<string, any[]>} src candles by source interval, as in barsFor
 * @param {{ fmt?: (n: number) => string, market?: any, marketName?: string }} [opts]
 * @returns {ReturnType<typeof readChart> | null} null when the prices it needs are missing
 */
export function readHealth(role, src, opts = {}) {
  const d = barsFor(role.setup, src), bigger = barsFor(role.bias, src);
  if (!d || !bigger) return null;
  const name = tf => TIMEFRAMES[tf].label.toLowerCase().replace(' ', '-');
  return readChart(d, { ...opts, bigger, names: { main: name(role.setup), bigger: name(role.bias) }, volume: !TIMEFRAMES[role.setup].intraday });
}

const emaArr = (v, n) => { const o = Array(v.length).fill(null), k = 2 / (n + 1); let e = null;
  for (let i = 0; i < v.length; i++) { if (i === n - 1) e = v.slice(0, n).reduce((a, b) => a + b) / n; else if (i >= n) e = v[i] * k + e * (1 - k); o[i] = e; } return o; };

/* ---------- one time frame ---------- */

/**
 * Read one time frame: trend, protected level, structure breaks, clarity, zones with their
 * validity, open gaps, scored levels and liquidity pools.
 * @param {Array<{t:any,o:number,h:number,l:number,c:number,v:number}>} d
 * @param {string} tf
 */
export function readFrame(d, tf) {
  if (!d || d.length < N.minCandles) return { tf, ok: false, reason: d ? `Only ${d.length} ${TIMEFRAMES[tf].label.toLowerCase()} candles` : 'No data' };
  const n = d.length - 1, c = d[n].c;
  const atr = atrArr(d), A = atr[n] || (d[n].h - d[n].l) || c * 0.01;
  const k = d.length > N.longHistory ? N.swingSide : N.swingSideShort;
  const z = swings(d, k);
  const H = z.filter(s => s.type === 'H'), L = z.filter(s => s.type === 'L');
  const rawTrend = trendOf(z);
  const lastH = H[H.length - 1], lastL = L[L.length - 1];

  let prot = null, trend = rawTrend;
  if (rawTrend === 'up' && lastH) prot = [...L].reverse().find(s => s.i < lastH.i) || lastL;
  if (rawTrend === 'down' && lastL) prot = [...H].reverse().find(s => s.i < lastL.i) || lastH;
  const protBroken = prot ? (prot.type === 'L' ? c < prot.p : c > prot.p) : false;
  if (protBroken) trend = 'range';

  /* structure breaks and clarity (b32: choppy structure means the wrong time frame) */
  const breaks = structureBreaks(d, z);
  const window = breaks.filter(b => b.i >= Math.max(0, n - 400) && b.i <= n - N.clarityHold);
  const held = window.filter(b => !d.slice(b.i + 1, b.i + 1 + N.clarityHold).some(x => b.dir > 0 ? x.c < b.level : x.c > b.level)).length;
  const clarity = window.length >= 4 ? held / window.length : null;
  const lastBreak = breaks[breaks.length - 1] || null;

  /* zones: order blocks with the validity checklist (b37) and internal vs swing (b08) */
  const zones = [];
  for (const br of breaks.slice(-N.zoneBreaks)) {
    if (!br.leg) continue;
    const ob = lastOpposite(d, br.leg.i, br.dir, N.zoneSize * (atr[br.leg.i] || A));
    if (!ob) continue;
    let failedAt = null, firstTouch = null;
    for (let i = br.i + 1; i <= n; i++) {
      const b = d[i];
      if (br.dir > 0 ? b.c < ob.lo : b.c > ob.hi) { failedAt = i; break; }
      if (firstTouch == null && (br.dir > 0 ? b.l <= ob.hi : b.h >= ob.lo)) firstTouch = i;
    }
    if (failedAt != null) continue;
    let gap = false;
    for (let i = Math.max(2, br.leg.i + 2); i <= Math.min(n, br.i + 1); i++)
      if (br.dir > 0 ? d[i - 2].h < d[i].l : d[i - 2].l > d[i].h) { gap = true; break; }
    const extremes = (br.dir > 0 ? L : H).filter(s => s.i <= br.i).slice(-3).map(s => s.p);
    const swingZone = extremes.length ? (br.dir > 0 ? ob.lo <= Math.min(...extremes) + N.zoneEdge * A : ob.hi >= Math.max(...extremes) - N.zoneEdge * A) : false;
    const fresh = firstTouch == null || firstTouch >= n - 2;
    const swept = !!br.swept, force = !!br.disp || gap;
    zones.push({ kind: 'order-block', dir: br.dir, lo: ob.lo, hi: ob.hi, from: ob.from, formed: br.i, swept, force, gap, fresh,
      scope: swingZone ? 'swing' : 'internal', valid: swept && force && fresh });
  }
  for (let a = zones.length - 1; a >= 0; a--) if (zones.slice(a + 1).some(y => y.from === zones[a].from)) zones.splice(a, 1);

  /* open fair value gaps in the last 60 candles: points of interest (b22) */
  const gaps = [];
  for (let i = Math.max(2, n - N.gapRecent); i <= n; i++) {
    if (d[i - 2].h < d[i].l) { const g = { dir: 1, lo: d[i - 2].h, hi: d[i].l, i }; if (!d.slice(i + 1).some(b => b.c < g.lo) && g.hi - g.lo > N.gapMin * A) gaps.push(g); }
    if (d[i - 2].l > d[i].h) { const g = { dir: -1, lo: d[i].h, hi: d[i - 2].l, i }; if (!d.slice(i + 1).some(b => b.c > g.hi) && g.hi - g.lo > N.gapMin * A) gaps.push(g); }
  }

  /* liquidity pools: untouched swing highs above, lows below */
  const above = H.filter(s => s.p > c && !d.slice(s.i + 1).some(b => b.h > s.p)).sort((a, b) => a.p - b.p);
  const below = L.filter(s => s.p < c && !d.slice(s.i + 1).some(b => b.l < s.p)).sort((a, b) => b.p - a.p);

  return { tf, ok: true, bars: d, n, close: c, atr: A, atrPct: A / c, swings: z, rawTrend, trend, protected: prot, protBroken,
    breaks, lastBreak, clarity, breaksCounted: window.length, zones, gaps, levels: scoreLevels(d, z, breaks, atr, A), pools: { above, below } };
}

/**
 * Support and resistance scored on the five criteria from b32: a turning point, several
 * rejections, acted as both support and resistance, a sharp move away, and recent.
 * Swing points within half an ATR are one level (levels are areas, not lines).
 */
export function scoreLevels(d, z, breaks, atr, A) {
  const n = d.length - 1, c = d[n].c, tol = N.levelWidth * A, start = Math.max(0, n - 500);
  const launches = new Set(breaks.filter(b => b.choch || b.mss).map(b => b.leg && b.leg.i).filter(i => i != null));
  const groups = [];
  for (const s of z.filter(x => x.i >= start).sort((a, b) => a.p - b.p)) {
    const g = groups[groups.length - 1];
    if (g && s.p - g.members[0].p <= tol) g.members.push(s); else groups.push({ members: [s] });
  }
  const recentFrom = n - Math.max(15, Math.round((n - start) * 0.08));
  const out = groups.map(g => {
    const m = g.members, p = m.reduce((s, x) => s + x.p, 0) / m.length;
    let episodes = 0, inEp = false;
    for (let i = start; i <= n; i++) {
      const b = d[i], touch = b.h >= p - tol / 2 && b.l <= p + tol / 2, away = b.c > p + tol / 2 || b.c < p - tol / 2;
      if (touch && away && !inEp) { episodes++; inEp = true; } else if (!touch) inEp = false;
    }
    const turning = m.some(s => launches.has(s.i));
    const rejections = m.length >= 2 && episodes >= 4;
    const bothRoles = m.some(s => s.type === 'H') && m.some(s => s.type === 'L');
    const sharp = m.some(s => { const after = d.slice(s.i + 1, s.i + 11); if (!after.length) return false;
      const move = s.type === 'L' ? Math.max(...after.map(b => b.h)) - s.p : s.p - Math.min(...after.map(b => b.l)); return move >= N.sharpMove * (atr[s.i] || A); });
    const recent = m.some(s => s.i >= recentFrom);
    const criteria = { turning, rejections, bothRoles, sharp, recent };
    return { price: p, lo: Math.min(...m.map(s => s.p)), hi: Math.max(...m.map(s => s.p)), touches: Math.max(episodes, m.length),
      score: Object.values(criteria).filter(Boolean).length, criteria, side: p >= c ? 'above' : 'below', last: Math.max(...m.map(s => s.i)) };
  });
  return out.filter(l => Math.abs(l.price - c) <= 12 * A).sort((a, b) => b.score - a.score || Math.abs(a.price - c) - Math.abs(b.price - c)).slice(0, 8);
}

/* ---------- the ladder ---------- */

const dirOf = t => t === 'up' ? 1 : t === 'down' ? -1 : 0;
const word = { up: 'uptrend', down: 'downtrend', range: 'range' };

/**
 * Read a role's three time frames together and decide the signal.
 * @param {{ bias: any, setup: any, trigger: any }} R readFrame results
 * @param {{ id: string }} role
 * @param {{ fmt?: (n:number)=>string }} [opts]
 */
export function readLadder(R, role, opts = {}) {
  const fmt = opts.fmt || (v => v.toFixed(2));
  const why = []; // { ok: true|false|null, text, rule }
  const B = R.bias, S = R.setup, T = R.trigger;
  if (!B?.ok || !S?.ok || !T?.ok) {
    const miss = [['bias', B], ['setup', S], ['trigger', T]].filter(([, f]) => !f?.ok).map(([k, f]) => `${k} chart: ${f?.reason || 'no data'}`);
    return { state: 'no-data', role: role.id, side: 0, title: 'Not enough data', summary: miss.join('; ') + '.', why, plan: null, aligned: null };
  }
  const price = T.close, dir = dirOf(B.trend), sDir = dirOf(S.trend), tDir = dirOf(T.trend);
  const names = { bias: TIMEFRAMES[B.tf].label, setup: TIMEFRAMES[S.tf].label, trigger: TIMEFRAMES[T.tf].label };

  why.push({ ok: dir !== 0, rule: 'top-down', text: `${names.bias} (bias): ${word[B.trend]}${B.protBroken ? ', its protected level just broke' : ''}.` });
  if (!dir) return { state: 'stand-aside', role: role.id, side: 0, title: 'Stand aside', summary: `The ${names.bias.toLowerCase()} chart is ranging, so there is no direction to trade with. Wait for it to trend.`, why, plan: null, aligned: false };

  const aligned = sDir === dir;
  why.push({ ok: aligned ? true : null, rule: 'top-down', text: aligned ? `${names.setup} (setup) agrees: ${word[S.trend]}.`
    : `${names.setup} (setup) is ${sDir ? 'against it, which inside a bigger trend is a pullback' : 'ranging'}; follow the bias and let the trigger chart say when (b38).` });

  /* point of interest on the setup chart: a zone or open gap in the bias direction (b22, b37) */
  const near = (lo, hi) => price >= lo - N.nearArea * S.atr && price <= hi + N.nearArea * S.atr;
  const pois = [
    ...S.zones.filter(zn => zn.dir === dir).map(zn => ({ ...zn, label: `${zn.valid ? 'valid ' : ''}${zn.scope} order block` })),
    ...S.gaps.filter(g => g.dir === dir).map(g => ({ ...g, kind: 'gap', valid: true, scope: 'internal', label: 'open fair value gap' })),
  ].filter(p => dir > 0 ? p.lo <= price + N.nearArea * S.atr : p.hi >= price - N.nearArea * S.atr)
    .sort((a, b) => Math.abs((a.lo + a.hi) / 2 - price) - Math.abs((b.lo + b.hi) / 2 - price));
  const poi = pois[0] || null;
  const atPoi = poi ? near(poi.lo, poi.hi) : false;
  const touched = poi ? T.bars.slice(-N.touchedRecent).some(b => b.l <= poi.hi && b.h >= poi.lo) : false;
  if (poi) {
    const checks = poi.kind === 'order-block' ? ` Checklist: ${poi.swept ? 'liquidity swept' : 'no sweep'}, ${poi.force ? 'left with force' : 'no displacement'}, ${poi.fresh ? 'untouched' : 'already revisited'}.` : '';
    why.push({ ok: atPoi || touched ? (poi.valid ? true : null) : false, rule: poi.kind === 'gap' ? 'fair-value-gap' : 'order-block',
      text: `Point of interest on the ${names.setup.toLowerCase()} chart: ${poi.label} ${fmt(poi.lo)} to ${fmt(poi.hi)}, ${atPoi ? 'price is in it now' : touched ? 'price came into it recently' : 'not reached yet'}.${checks}` });
  } else why.push({ ok: false, rule: 'pullback-needs-poi', text: `No zone or open gap on the ${names.setup.toLowerCase()} chart to buy a pullback from. Entering just because price dipped is the mistake b22 warns about.` });

  /* trigger: a recent break of structure on the small chart in the bias direction */
  const lb = T.lastBreak, nT = T.n;
  const fired = lb && lb.dir === dir && nT - lb.i <= N.triggerRecent && (touched || atPoi);
  why.push({ ok: fired ? true : false, rule: 'choch-vs-mss',
    text: fired ? `${names.trigger} (trigger): ${lb.choch ? 'change of character' : 'break of structure'} ${dir > 0 ? 'up' : 'down'} through ${fmt(lb.level)} ${nT - lb.i === 0 ? 'on the latest candle' : `${nT - lb.i} candles ago`}.`
      : `${names.trigger} (trigger): no break of structure ${dir > 0 ? 'up' : 'down'} yet${tDir === -dir ? '; the small chart is still moving against the bias' : ''}.` });

  /* plan: entry, invalidation, targets, reward to risk, room to the next level */
  const cands = [];
  if (fired && lb.leg) cands.push(dir > 0 ? lb.leg.p : lb.leg.p);
  if (poi) cands.push(dir > 0 ? poi.lo : poi.hi);
  if (S.protected) cands.push(S.protected.p);
  const valid = cands.filter(p => dir > 0 ? p < price : p > price);
  const inval = valid.length ? (dir > 0 ? Math.max(...valid) : Math.min(...valid)) : null;
  const pools = (dir > 0 ? S.pools.above : S.pools.below).map(s => s.p);
  const bigPools = (dir > 0 ? B.pools.above : B.pools.below).map(s => s.p);
  const targets = [...new Set([...pools.slice(0, 1), ...bigPools.slice(0, 1)])].filter(p => dir > 0 ? p > price : p < price).sort((a, b) => dir * (a - b));
  const risk = inval != null ? Math.abs(price - inval) : null;
  const rr = risk && targets[0] != null ? Math.abs(targets[0] - price) / risk : null;
  const wall = B.levels.filter(l => l.score >= N.strongLevel && (dir > 0 ? l.price > price + 0.1 * B.atr : l.price < price - 0.1 * B.atr))
    .sort((a, b) => Math.abs(a.price - price) - Math.abs(b.price - price))[0];
  const room = wall && risk ? Math.abs(wall.price - price) / risk : null;
  if (wall) why.push({ ok: room == null ? null : room >= N.minRoom, rule: 'room-to-next-level',
    text: `Next strong ${names.bias.toLowerCase()} level ${fmt(wall.price)} (scores ${wall.score} of 5)${room != null ? `, ${room.toFixed(1)} times the risk away` : ''}.${room != null && room < N.minRoom ? ' Not enough room before it.' : ''}` });
  if (rr != null) why.push({ ok: rr >= N.minReward, rule: 'reward-to-risk', text: `Reward to risk ${rr.toFixed(1)} to 1 to the next pool at ${fmt(targets[0])}.${rr < N.minReward ? ' Below two to one.' : ''}` });

  const plan = inval != null ? { side: dir, entry: price, invalidation: inval, targets, rr, riskPct: risk / price } : null;
  const side = dir > 0 ? 'Buy' : 'Downward';
  let state, title, summary;
  if (fired && plan && rr != null && rr >= N.minReward && (room == null || room >= N.minRoom)) {
    state = 'signal'; title = `${side} signal`;
    summary = `${dir > 0 ? 'Buy' : 'Turning down'} near ${fmt(price)}. Wrong on a ${names.trigger.toLowerCase()} close ${dir > 0 ? 'below' : 'above'} ${fmt(inval)}; first target ${fmt(targets[0])}.`;
  } else if (fired && plan) {
    state = 'poor-rr'; title = `${side} setup, poor reward`;
    summary = rr == null ? 'The trigger fired but there is no clear target in the loaded history.' : `The trigger fired but the target or the next level is too close for the risk. Skip it or wait for a better price.`;
  } else if (poi && (atPoi || touched)) {
    state = 'wait-trigger'; title = `${side} setup forming`;
    summary = `Price is at a ${names.setup.toLowerCase()} point of interest. Wait for a ${names.trigger.toLowerCase()} break of structure ${dir > 0 ? 'up' : 'down'} before acting.`;
  } else {
    state = 'wait-pullback'; title = `Wait for a pullback`;
    summary = poi ? `The ${names.bias.toLowerCase()} trend is ${word[B.trend]}. Wait for price to come back to ${fmt(poi.lo)} to ${fmt(poi.hi)}; do not chase.`
      : `The ${names.bias.toLowerCase()} trend is ${word[B.trend]}, but there is no zone to trade from yet. Do not chase.`;
  }
  return { state, role: role.id, side: dir, title, summary, why, plan, aligned, poi };
}

/* ---------- suggesting a role for a stock ---------- */

/**
 * Suggest which trading role fits a stock (doc "Suggesting a time frame for a stock").
 * Uses structure clarity on each role's setup and bias charts, daily volatility and
 * dollar volume. Earnings dates are not loaded yet.
 * @param {Record<string, any>} frames readFrame results keyed by time frame
 * @param {any[]} daily daily bars
 */
export function suggestRole(frames, daily) {
  const n = daily.length - 1, atr = atrArr(daily)[n], atrPct = atr / daily[n].c;
  const dv = daily.slice(-20).reduce((s, b) => s + b.c * b.v, 0) / 20;
  const scored = ROLES.map(r => {
    const s = frames[r.setup], b = frames[r.bias];
    if (!s?.ok || s.clarity == null) return { role: r, fit: null, reasons: [`not enough ${TIMEFRAMES[r.setup].label.toLowerCase()} history`] };
    let fit = s.clarity * 0.65 + (b?.ok && b.clarity != null ? b.clarity : s.clarity) * 0.35;
    const reasons = [`${Math.round(s.clarity * 100)}% of ${TIMEFRAMES[r.setup].label.toLowerCase()} breaks held`];
    if (r.id === 'day') {
      if (atrPct < 0.015) { fit -= 0.15; reasons.push(`moves only ${(atrPct * 100).toFixed(1)}% a day`); }
      if (dv < 2e8) { fit -= 0.2; reasons.push('thin trading for intraday'); }
    }
    if (r.id === 'short' && atrPct < 0.01) { fit -= 0.1; reasons.push(`moves only ${(atrPct * 100).toFixed(1)}% a day`); }
    if (r.id === 'long' && b?.ok && b.trend !== 'range') { fit += 0.05; reasons.push(`monthly ${word[b.trend]}`); }
    return { role: r, fit, reasons };
  });
  const ranked = scored.filter(x => x.fit != null).sort((a, b) => b.fit - a.fit);
  return { best: ranked[0] || null, ranked: scored, atrPct, dollarVolume: dv };
}

/* ---------- market regime ---------- */

/**
 * Market regime banner: Nasdaq (QQQ) against its 21-day EMA, where two closes above give the
 * timing model's buy signal (b06), and the S&P 500 (SPY) against its 200-day average (v12).
 */
export function marketRegime(qqq, spy) {
  const out = {};
  if (qqq && qqq.length > 30) {
    const c = qqq.map(b => b.c), e = emaArr(c, N.timingAverage), n = c.length - 1;
    let run = 0; const side = c[n] > e[n] ? 1 : -1;
    for (let i = n; i >= 0 && e[i] != null && (c[i] > e[i] ? 1 : -1) === side; i--) run++;
    out.timing = { side, run, on: side > 0 && run >= N.timingDays, off: side < 0 && run >= N.timingDays, ema: e[n], close: c[n] };
  }
  if (spy && spy.length > N.marketAverage) {
    const c = spy.map(b => b.c), m = smaArr(c, N.marketAverage), n = c.length - 1;
    out.trend = { above: c[n] > m[n], sma: m[n], close: c[n] };
  }
  const t = out.timing, s = out.trend;
  out.tone = t && s ? (t.on && s.above ? 1 : t.off && !s.above ? -1 : 0) : 0;
  return out;
}
