// Stockfolio chart workstation.
// Ported from the original single-page prototype (charting/index.html). The logic is
// kept close to the original; it renders into the markup from chart-app.tsx, looks up
// elements by data-el, loads prices from /api/prices, and cleans up on unmount.
/* eslint-disable */
import * as LC from 'lightweight-charts';
import { LESSON_VIDEOS, ruleById, RULES } from '@/lib/chart-rules/library';
import { roleById, TIMEFRAMES, barsFor, readFrame, readHealth, readLadder, suggestRole, marketRegime } from '@/lib/chart-rules/ladder';
import { plainHealth, plainSign, plainTrend, plainHeadline, plainMarket, momentumWord, LEVEL_CAVEAT, plainLevel, plainShape, SHAPE_CAVEAT, VIEW_NAMES, TREND_WORDS, HOLD } from '@/lib/chart-rules/plain';
import { factVerdict } from '@/lib/chart-rules/facts';
import { gainWords, shareWords } from '@/lib/chart-rules/position';
import { findLevels } from '@/lib/chart-rules/levels';
import { findShape } from '@/lib/chart-rules/shapes';
import { compareDrop } from '@/lib/chart-rules/decide';
import { readMeans } from '@/lib/chart-rules/means';
// what to do, for the version with signals only: never reached when `plans` is on
import { isFalling, thinkAgainPrice } from '@/lib/advice/decide';
import { ladderWords } from '@/lib/advice/ladder';
import { readAdvice } from '@/lib/advice/means';
import { offerParts } from '@/lib/advice/parts';
import { adviseFor, belowAdvice, budgetAdvice, weightAdvice } from '@/lib/advice/position';
import { explainSignal, plainChecks, plainVerdict } from '@/lib/advice/words';
import { extendedTime, SESSION_NAMES } from '@/lib/session';
import { watchQuotes } from '@/lib/live-quotes';
import { mountWatchlists } from './watchlists';
import { mountAlerts } from './alerts';
import { mountHoldings } from './holdings';
import { mountDecide } from './decide';
import { mountParts } from './parts';
import { mountRisk } from './risk';
import { mountCompany } from './company';
import { mountMeans } from './means';
import { priceChances, chanceWords, AHEAD, CHANCE_TEST, OWNER_TEST } from '@/lib/chart-rules/chance';
import { mountTrades } from './trades';
import { mountBadges } from './badges';
import { mountTabs } from './tabs';
import { mountMyLists } from './my-lists';
import { answerHtml } from './answer';
import { earningsMove, readMix, readRisk } from '@/lib/chart-rules/risk';
import { readOutlook, SPANS } from '@/lib/chart-rules/outlook';

/**
 * Starts the chart inside `root` and returns a function that tears it down.
 * @param {HTMLElement} root
 * @param {{ compare?: boolean, price_levels?: boolean, new_layout?: boolean, member_plans?: boolean }} [features] switched off by the owner when false.
 *   new_layout: the page has the answer band and tabs (chart-app.tsx has both sets of markup)
 *   member_plans: members write their own plans, so nothing here says what to do; the facts go to `onFacts` (plan-page.tsx)
 * @param {{ plan?: string, onView?: (role: string) => void, onFacts?: (x: any) => void, onOwned?: (list: string[]) => void }} [hold] the member's "My time frame" role, who to tell when the page shows another,
 *   and who gets what is known about the stock on screen and the stocks they own
 * @returns {{ dispose: () => void, setPlan: (role: string) => void, backToPlan: () => void, open: (sym: string) => Promise<boolean>, setMarks: (marks: { price: number, title: string }[]) => void }}
 */
export function mountChart(root, features = {}, hold = {}) {
  let disposed = false;
  const cleanups = [];
  const on = (target, type, fn) => { target.addEventListener(type, fn); cleanups.push(() => target.removeEventListener(type, fn)); };

  const plans = features.member_plans === true, tabbed = plans || features.new_layout === true;
  let booted = false; // the parts of the page can answer before everything below is set up
  const again = () => { if (booted && !disposed) ladderPaint(); };
  const tellOwned = () => hold.onOwned?.(holdings.owned());
  const $ = id => root.querySelector(`[data-el="${id}"]`);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  /* ---------- indicator maths ---------- */
  const sma = (v, n) => { const o = Array(v.length).fill(null); let s = 0; for (let i = 0; i < v.length; i++) { s += v[i]; if (i >= n) s -= v[i-n]; if (i >= n-1) o[i] = s/n; } return o; };
  const ema = (v, n) => { const o = Array(v.length).fill(null), k = 2/(n+1); let e = null, s = 0, c = 0;
    for (let i = 0; i < v.length; i++) { if (v[i] == null) continue; if (e == null) { s += v[i]; c++; if (c === n) { e = s/n; o[i] = e; } } else { e = v[i]*k + e*(1-k); o[i] = e; } } return o; };
  const stdev = (v, n, m) => v.map((_, i) => { if (m[i] == null) return null; let s = 0; for (let j = i-n+1; j <= i; j++) s += (v[j]-m[i])**2; return Math.sqrt(s/n); });
  const rsi = (v, n) => { const o = Array(v.length).fill(null); let g = 0, l = 0;
    for (let i = 1; i < v.length; i++) { const d = v[i]-v[i-1], up = Math.max(d,0), dn = Math.max(-d,0);
      if (i <= n) { g += up; l += dn; if (i === n) { g /= n; l /= n; o[i] = l === 0 ? 100 : 100 - 100/(1+g/l); } }
      else { g = (g*(n-1)+up)/n; l = (l*(n-1)+dn)/n; o[i] = l === 0 ? 100 : 100 - 100/(1+g/l); } } return o; };
  const atr = (d, n) => { const tr = d.map((b, i) => i ? Math.max(b.h-b.l, Math.abs(b.h-d[i-1].c), Math.abs(b.l-d[i-1].c)) : b.h-b.l);
    const o = Array(d.length).fill(null); let a = null; for (let i = 0; i < d.length; i++) { if (i === n-1) a = tr.slice(0,n).reduce((x,y)=>x+y)/n; else if (i >= n) a = (a*(n-1)+tr[i])/n; o[i] = a; } return o; };
  const macd = (v, f, s, g) => { const a = ema(v,f), b = ema(v,s), m = v.map((_, i) => a[i]!=null && b[i]!=null ? a[i]-b[i] : null), sg = ema(m, g);
    return { m, sg, h: m.map((x, i) => x!=null && sg[i]!=null ? x-sg[i] : null) }; };
  const stoch = (d, n, sm) => { const k = d.map((b, i) => { if (i < n-1) return null; let hh = -Infinity, ll = Infinity; for (let j = i-n+1; j <= i; j++) { hh = Math.max(hh, d[j].h); ll = Math.min(ll, d[j].l); } return hh === ll ? 50 : (b.c-ll)/(hh-ll)*100; });
    const ks = smaNull(k, sm); return { k: ks, d: smaNull(ks, 3) }; };
  const smaNull = (v, n) => v.map((_, i) => { if (i < n-1) return null; let s = 0; for (let j = i-n+1; j <= i; j++) { if (v[j] == null) return null; s += v[j]; } return s/n; });
  const heikin = d => { const o = []; d.forEach((b, i) => { const c = (b.o+b.h+b.l+b.c)/4, op = i ? (o[i-1].o+o[i-1].c)/2 : (b.o+b.c)/2; o.push({ t: b.t, o: op, h: Math.max(b.h, op, c), l: Math.min(b.l, op, c), c }); }); return o; };

  /* ---------- state ---------- */
  const IND = [
    { id: 'sma1', name: 'SMA', plain: 'Short average', p: [20], on: false, col: '#e3a10b' },
    { id: 'sma2', name: 'SMA', plain: 'Medium average', p: [50], on: true, col: '#2e8fb8' },
    { id: 'sma3', name: 'SMA', plain: 'Long average', p: [200], on: true, col: '#e5484d' },
    { id: 'ema1', name: 'EMA', plain: 'Fast average', p: [21], on: false, col: '#9a5fd0' },
    { id: 'bb',   name: 'Bollinger', plain: 'Usual price band', p: [20, 2], on: false, col: '#7d8a91' },
    { id: 'vol',  name: 'Volume', plain: 'Shares traded', p: [], on: true, col: '#7d8a91' },
    { id: 'rsi',  name: 'RSI', plain: 'Momentum', p: [14], on: false, col: '#9a5fd0', pane: 1 },
    { id: 'macd', name: 'MACD', plain: 'Trend strength', p: [12, 26, 9], on: false, col: '#2e8fb8', pane: 1 },
    { id: 'stoch',name: 'Stochastic', plain: 'Place in recent range', p: [14, 3], on: false, col: '#e3a10b', pane: 1 },
  ];
  // How much the chart shows, from least to most.
  const PRESETS = [['Simple', ['vol']], ['Standard', ['sma2', 'sma3', 'vol']], ['Detailed', ['sma1', 'sma2', 'sma3', 'vol', 'rsi', 'macd']]];
  const showing = () => IND.filter(x => x.on).map(x => x.id).join();
  const RANGES = [['1W', 5, 'in a week'], ['1M', 21, 'in a month'], ['3M', 63, 'in three months'], ['6M', 126, 'in six months'], ['1Y', 252, 'in a year'], ['2Y', 504, 'in two years'], ['5Y', 1260, 'in five years'], ['All', 0, '']];
  const FEWEST = 8; // candles that still make a chart; shorter periods are not offered
  const PER_DAY = { '5m': 78, '15m': 26, '1h': 7, '4h': 2, '1d': 1, '1w': 1 / 5, '1mo': 1 / 21 };
  const store = { get(k, d) { try { const v = localStorage.getItem('sf.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
                  set(k, v) { try { localStorage.setItem('sf.' + k, JSON.stringify(v)); } catch {} } };
  const S = Object.assign({ sym: 'AAPL', cmp: '', range: '1Y', ctype: 'candle', log: false, ind: {}, role: 'medium', view: 'setup' }, store.get('ui', {}));
  // How deep each card is opened: 0 the answer, 1 the reasons in plain words, 2 the technical detail.
  const DEPTH_CARDS = ['signal', 'health', 'facts', 'company'];
  S.depth = Object.fromEntries(DEPTH_CARDS.map(k => [k, [0, 1, 2].includes(S.depth?.[k]) ? S.depth[k] : 0]));
  delete S.explain;
  S.shape = S.shape !== false; // whether a shape is drawn on the chart
  S.steps = S.steps !== false; // whether the prices where buyers and sellers stepped in are drawn on it
  S.signs = S.signs !== false; // whether the signs of the chart health are marked on it
  let plan = roleById[hold.plan] ? hold.plan : 'medium'; // S.role differs from it only while another holding time is tried on a stock
  S.role = plan;
  /** Shows another time frame. The chart then goes back as far as the picture on top, until the member picks a period. */
  const showRole = id => { S.role = id; if (S.rangeFor === id) return; S.rangeFor = id; S.range = RANGES.find(r => r[1] === SPANS[id].back)[0]; };
  showRole(plan);
  if (!['bias', 'setup', 'trigger'].includes(S.view)) S.view = 'setup';
  IND.forEach(x => { x.p0 = x.p; const s = S.ind[x.id]; if (s) { x.on = s.on; if (s.p && s.p.length === x.p.length) x.p = s.p; } });
  // Anyone still on the old default set of indicators moves to the simpler one; a chosen set is kept.
  if (!S.v && showing() === PRESETS[2][1].join() && IND.every(x => !S.ind[x.id] || String(S.ind[x.id].p) === String(x.p0))) IND.forEach(x => { x.on = PRESETS[1][1].includes(x.id); });
  S.v = 2;
  let levels = features.price_levels === false ? {} : store.get('levels', {});
  if (features.compare === false) S.cmp = '';
  const names = store.get('names', {});
  const TICKER = /^[A-Z][A-Z0-9.-]{0,15}$/;
  const rememberName = (s, n) => { if (s && n && n !== s && names[s] !== n) { names[s] = n; store.set('names', names); } };
  let index = [], cache = {}, imported = {}, chart = null, main = null, drawing = false, sigCache = null;
  const icache = {}, frameCache = {};

  let partsState = null; // what "Buy in parts" has to say: { label, due, plan }, or null
  let stale = false; // the chart was drawn while its panel was closed, so it had no size
  const tabs = tabbed ? mountTabs($('tabs'), root, { on, names: plans ? { means: 'Every reason' } : {}, onOpen: id => {
    if (id === 'chart' && stale) render(false);
    if (id === 'decide') decide.open();
  } }) : null;
  if (tabs) cleanups.push(() => tabs.dispose());
  let lists = null;
  const wl = mountWatchlists($('wl'), $('star'), { open: s => { lists?.close(); openSym(s); }, esc, money: (v, s) => money(v, s), name: s => meta(s).n, store, on, say: text => { if (lists && !lists.isOpen()) $('hint').textContent = text; } });
  cleanups.push(() => wl.dispose());
  const alerts = mountAlerts($('alert'), { esc, on, plain: plans, roleName: id => roleById[id]?.name || id, onChange: again });
  cleanups.push(() => alerts.dispose());
  const holdings = mountHoldings($('own'), { esc, on, plain: plans, onChange: () => { tellOwned(); alerts.setPosition(holdings.get(S.sym)); lists?.refresh(); if (index.length) ladderRead(S.sym); }, onReady: () => { tellOwned(); again(); } });
  cleanups.push(() => holdings.dispose());
  const decide = mountDecide($('decide'), { esc, on, tab: tabbed ? () => tabs.current() === 'decide' : null });
  cleanups.push(() => decide.dispose());
  const parts = mountParts($('parts'), { esc, on, onState: next => { partsState = next; again(); } });
  cleanups.push(() => parts.dispose());
  const risk = mountRisk($('risk'), $('coming'), { esc, onRead: x => { if (tabbed) { tabs.say('bumpy', x.ride); tabs.say('coming', x.soon); } again(); } });
  cleanups.push(() => risk.dispose());
  const trades = mountTrades($('trades'), { esc, on, onChange: () => markTrades() });
  cleanups.push(() => trades.dispose());
  if (tabbed) {
    lists = mountMyLists($('lists'), $('listpanel'), $('mine'), { esc, on, money: (v, s) => money(v, s), name: s => meta(s).n, owned: () => holdings.owned(), current: () => S.sym, open: s => openSym(s) });
    cleanups.push(() => lists.dispose());
  }
  const save = () => { S.ind = Object.fromEntries(IND.map(x => [x.id, { on: x.on, p: x.p }])); store.set('ui', { ...S, role: plan }); };

  /* ---------- data ---------- */
  async function load(sym) {
    if (imported[sym]) return imported[sym];
    if (cache[sym]) return cache[sym];
    const r = await fetch('/api/prices/' + encodeURIComponent(sym));
    if (!r.ok) { const b = await r.json().catch(() => ({})); throw new Error(b.error || 'No data for ' + sym); }
    const rows = await r.json();
    const nm = r.headers.get('x-ticker-name'); if (nm) rememberName(sym, decodeURIComponent(nm));
    return cache[sym] = rows.map(a => ({ t: a[0], o: +a[1], h: +a[2], l: +a[3], c: +a[4], v: +a[5] || 0 }));
  }
  /** Source candles: '1d' from the daily snapshot, '1h' / '15m' / '5m' from the intraday route. */
  async function loadSrc(sym, src) {
    if (src === '1d') return load(sym);
    if (imported[sym]) throw new Error('No intraday data for imported files');
    const key = sym + ':' + src;
    return icache[key] ??= await fetchBars(sym, src);
  }
  async function fetchBars(sym, src) {
    const r = await fetch('/api/bars/' + encodeURIComponent(sym) + '?tf=' + src);
    if (!r.ok) throw new Error('No ' + src + ' data for ' + sym);
    const rows = await r.json();
    return rows.map(a => ({ t: +a[0], o: +a[1], h: +a[2], l: +a[3], c: +a[4], v: +a[5] || 0 }));
  }
  /** Candles for one time frame of the ladder. */
  async function loadTf(sym, tf) {
    const bars = barsFor(tf, { [TIMEFRAMES[tf].src]: await loadSrc(sym, TIMEFRAMES[tf].src) });
    if (!bars || !bars.length) throw new Error('No data');
    return bars;
  }
  const viewTf = () => roleById[S.role][S.view];
  const periods = tf => RANGES.filter(([, days]) => !days || days * PER_DAY[tf] >= FEWEST);
  /** The period on screen: the chosen one, or the shortest that these candles can show. */
  const period = tf => { const list = periods(tf); return list.find(r => r[0] === S.range) ?? list[0]; };
  function parseCSV(text) {
    const lines = text.trim().split(/\r?\n/).filter(Boolean);
    const head = lines[0].split(/[,;\t]/).map(h => h.trim().replace(/^"|"$/g, '').toLowerCase());
    const f = (...names) => head.findIndex(h => names.includes(h));
    const iD = f('date', 'time', 'timestamp', 'datetime'), iC = f('close', 'close/last', 'price', 'adj close');
    if (iD < 0 || iC < 0) throw new Error('Need Date and Close columns');
    const iO = f('open'), iH = f('high'), iL = f('low'), iV = f('volume', 'vol');
    const num = s => +String(s ?? '').replace(/[$"\s]/g, '').replace(/,(?=\d{3})/g, '');
    const out = [];
    for (const ln of lines.slice(1)) {
      const c = ln.split(/[,;\t](?=(?:[^"]*"[^"]*")*[^"]*$)/);
      const dt = new Date(String(c[iD]).replace(/"/g, '').trim()); if (isNaN(dt)) continue;
      const t = dt.getFullYear() + '-' + String(dt.getMonth()+1).padStart(2,'0') + '-' + String(dt.getDate()).padStart(2,'0');
      const cl = num(c[iC]); if (!isFinite(cl)) continue;
      const o = iO >= 0 ? num(c[iO]) : cl, h = iH >= 0 ? num(c[iH]) : cl, l = iL >= 0 ? num(c[iL]) : cl;
      out.push({ t, o: isFinite(o) ? o : cl, h: isFinite(h) ? h : cl, l: isFinite(l) ? l : cl, c: cl, v: iV >= 0 ? num(c[iV]) || 0 : 0 });
    }
    out.sort((a, b) => a.t < b.t ? -1 : 1);
    return out.filter((b, i) => !i || b.t !== out[i-1].t);
  }

  /* ---------- formatting ---------- */
  const meta = s => index.find(x => x.s === s) || { s, n: names[s] || s, c: 'USD' };
  const money = (v, s) => { const c = meta(s).c || 'USD'; try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: c, maximumFractionDigits: v >= 1000 ? 0 : 2 }).format(v); } catch { return v.toFixed(2); } };
  const pct = v => (v >= 0 ? '+' : '') + (v*100).toFixed(1) + '%';
  const num2 = v => v == null ? '–' : Math.abs(v) >= 1000 ? v.toLocaleString(undefined, { maximumFractionDigits: 0 }) : v.toFixed(2);
  const vol = v => v >= 1e9 ? (v/1e9).toFixed(2)+'B' : v >= 1e6 ? (v/1e6).toFixed(1)+'M' : v >= 1e3 ? (v/1e3).toFixed(0)+'K' : String(v);
  const longDate = t => typeof t === 'number' ? new Date(t * 1000).toLocaleString(undefined, { timeZone: 'UTC', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET'
    : new Date(t + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  /** A theme color as [r, g, b]. The browser resolves light-dark() for us. */
  const cssColor = name => {
    const el = document.createElement('i'); el.style.color = `var(${name})`; root.appendChild(el);
    const c = getComputedStyle(el).color.match(/[\d.]+/g).slice(0, 3).map(Number); el.remove(); return c;
  };
  const rgba = (c, a = 1) => `rgba(${c.map(Math.round).join(',')},${a})`;
  const when = t => typeof t === 'number' ? longDate(t) : new Date(t + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

  /** How deep a card is open. A tab was opened on purpose, so there the reasons are always on show. */
  const depthOf = card => tabbed ? Math.max(1, S.depth[card]) : S.depth[card];
  /** The control that opens a card one level deeper or closes it again. */
  const depthBar = (card, more, detail) => { const d = depthOf(card);
    return '<p class="depth">' + (d === 0 ? `<button type="button" data-depth="1" aria-expanded="false">${more}</button>`
      : (d === 1 ? `<button type="button" data-depth="2" aria-expanded="false">${detail}</button>` : '')
        + (tabbed && d === 1 ? '' : `<button type="button" class="quiet" data-depth="${d - 1}" aria-expanded="true">${d === 1 ? 'Show less' : 'Hide technical detail'}</button>`)) + '</p>'; };
  const onDepth = (box, card, paint) => on(box, 'click', e => {
    const b = e.target.closest('button[data-depth]'); if (!b) return;
    S.depth[card] = +b.dataset.depth; save(); paint();
    box.querySelector('button[data-depth]')?.focus({ preventScroll: true });
  });

  let rating = null, compared; // the company's letter and its words, once known, and all its comparisons (undefined while they load)
  const company = mountCompany({ first: $('company-first')?.closest('.sec') ?? null, below: $('company').parentElement, line: $('company-line') }, {
    esc, on, plain: plans, depth: () => depthOf('company'), setDepth: n => { S.depth.company = n; save(); }, depthBar: (more, detail) => depthBar('company', more, detail),
    onRead: (V, r) => { rating = V; compared = r; if (!tabbed) { again(); return; } tabs.say('company', V?.letter ? `${V.letter}, ${V.title.replace(/ company$/, '').toLowerCase()}` : V?.group ? { top: 'Stronger than most', middle: 'About average', bottom: 'Weaker than most' }[V.group] : 'No letter', V?.tone); again(); },
  });
  cleanups.push(() => company.dispose());
  const means = mountMeans($('means'), $('figures'), { esc, on, read: plans ? readMeans : readAdvice, onRead: n => { if (tabbed) tabs.say('means', plans ? `${n} points and sources` : `${n} points, and why`); } });
  /** Its industry, news, filings, last report and figures, with the prices of the industry's fund: symbol -> { info, fund }. While loading it is {}, and info is null when that failed. */
  const about = {};
  let market = null; // daily prices of the S&P 500 fund
  async function aboutRead(sym) {
    if (imported[sym] || sym.endsWith('-USD') || (about[sym] && about[sym].info !== null)) return;
    const a = about[sym] = {};
    const [info] = await Promise.all([fetch('/api/about/' + encodeURIComponent(sym)).then(r => r.ok ? r.json() : null).catch(() => null), market ? null : load('SPY').then(d => { market = d; }, () => {})]);
    if (info?.group) a.fund = await load(info.group.fund).catch(() => null);
    a.info = info;
    if (!disposed && sym === S.sym) { ladderPaint(); decideNow(); companyRead(); }
  }
  /** Its industry's fund with prices, as compareDrop wants it, or null. */
  const groupOf = sym => { const a = about[sym]; return a?.info?.group && a.fund ? { ...a.info.group, daily: a.fund } : null; };

  /* ---------- controls ---------- */
  const paintPresets = () => { $('presets').innerHTML = PRESETS.map(([n, ids], i) => `<button type="button" data-preset="${i}" aria-pressed="${showing() === ids.join()}">${n}</button>`).join(''); };
  function buildControls() {
    if (document.activeElement !== $('sym')) $('sym').value = S.sym;
    if (document.activeElement !== $('cmp')) $('cmp').value = S.cmp;
    $('cmpx').hidden = !S.cmp;
    wl.setCurrent(S.sym, !imported[S.sym]);
    alerts.setCurrent(S.sym, S.role, !imported[S.sym]);
    holdings.setCurrent(S.sym, !imported[S.sym]);
    trades.setCurrent(S.sym, !imported[S.sym]);
    companyRead();
    alerts.setPosition(holdings.get(S.sym));
    hold.onView?.(S.role);
    tabs?.companyFirst(S.role === 'long');
    lists?.refresh();
    const role = roleById[S.role];
    $('rungs').innerHTML = ['bias', 'setup', 'trigger'].map(k => `<button type="button" data-view="${k}" aria-pressed="${S.view === k}" title="${esc(k[0].toUpperCase() + k.slice(1))} chart, ${esc(TIMEFRAMES[role[k]].label.toLowerCase())} candles"><b>${VIEW_NAMES[k]}</b><small>${esc(TIMEFRAMES[role[k]].label)}</small></button>`).join('');
    paintPresets();
    $('tools').textContent = S.cmp ? `Customize · vs ${S.cmp}` : 'Customize';
    $('ranges').innerHTML = periods(viewTf()).map(([r]) => `<button type="button" data-r="${r}" aria-pressed="${period(viewTf())[0] === r}">${r}</button>`).join('');
    $('ctype').value = S.ctype;
    $('log').setAttribute('aria-pressed', S.log);
    $('ind').innerHTML = IND.map(x => `<label><input type="checkbox" data-i="${x.id}" ${x.on ? 'checked' : ''}><span class="sw" style="background:${x.col}"></span><span class="nm">${x.plain}${x.plain === x.name ? '' : ` <small>${x.name}</small>`}</span>${x.p.map((p, j) => ` <input type="number" aria-label="${x.name} setting ${j+1}" data-i="${x.id}" data-j="${j}" value="${p}" min="${x.id === 'bb' && j === 1 ? 0.5 : 2}" max="400" step="${x.id === 'bb' && j === 1 ? 0.5 : 1}">`).join('')}</label>`).join('');
  }

  /* ---------- chart ---------- */
  function themeOpts() {
    const [bg, ink, mute, rule, up, down, accent] = ['--bg', '--ink', '--mute', '--rule', '--up', '--down', '--slate'].map(cssColor);
    return { shape: rgba(accent, 0.85), bg: rgba(bg), ink: rgba(ink), mute: rgba(mute), rule: rgba(rule), grid: rgba(rule, 0.45), accent: rgba(accent),
      up: rgba(up), down: rgba(down), upSoft: rgba(up, 0.3), downSoft: rgba(down, 0.3), upMid: rgba(up, 0.6), downMid: rgba(down, 0.6) };
  }
  const line = (pane, color, extra = {}) => chart.addSeries(LC.LineSeries, { color, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, ...extra }, pane);
  const pts = (d, v) => d.map((b, i) => v[i] == null ? { time: b.t } : { time: b.t, value: v[i] });

  let series = {}, tradeMarks = null, drawTrades = () => {};
  const markTrades = () => { if (chart) drawTrades(); };
  async function render(keepRange) {
    let data, daily, tf = viewTf();
    try { daily = await load(S.sym); } catch (e) { $('status') && ($('status').textContent = e.message); return; }
    try { data = tf === '1d' ? daily : await loadTf(S.sym, tf); }
    catch { data = daily; tf = '1d'; if (!drawing) $('hint').textContent = `No ${TIMEFRAMES[viewTf()].label.toLowerCase()} candles for ${S.sym}; showing daily.`; }
    const cmpData = S.cmp && tf === '1d' ? await load(S.cmp).catch(() => null) : null;
    if (disposed) return;
    const T = themeOpts();
    const oldRange = keepRange && chart ? chart.timeScale().getVisibleLogicalRange() : null;
    if (chart) chart.remove();
    stale = !$('chart').offsetWidth;
    liveLine = null; // it went with the old chart
    $('chart').innerHTML = '';
    chart = LC.createChart($('chart'), {
      autoSize: true,
      layout: { background: { type: 'solid', color: T.bg }, textColor: T.mute, fontFamily: getComputedStyle(root).fontFamily, fontSize: 12, panes: { separatorColor: T.rule, separatorHoverColor: T.rule, enableResize: true } },
      grid: { vertLines: { color: T.grid }, horzLines: { color: T.grid } },
      rightPriceScale: { borderVisible: false, mode: cmpData ? 2 : S.log ? 1 : 0 },
      timeScale: { borderVisible: false, rightOffset: 4, minBarSpacing: 0.5, timeVisible: TIMEFRAMES[tf].intraday === true },
      crosshair: { mode: 0 },
    });
    series = {};
    candles = new Map(data.map(b => [b.t, b]));
    const c = data.map(b => b.c);
    const on = id => IND.find(x => x.id === id).on, P = id => IND.find(x => x.id === id).p, col = id => IND.find(x => x.id === id).col;

    // price
    if (S.ctype === 'line' || cmpData) {
      main = line(0, T.ink, { lastValueVisible: true, crosshairMarkerVisible: true, title: cmpData ? S.sym : '' });
      main.setData(data.map(b => ({ time: b.t, value: b.c })));
    } else {
      main = chart.addSeries(LC.CandlestickSeries, { upColor: T.up, downColor: T.down, wickUpColor: T.up, wickDownColor: T.down, borderVisible: false, priceLineVisible: true }, 0);
      main.setData((S.ctype === 'ha' ? heikin(data) : data).map(b => ({ time: b.t, open: b.o, high: b.h, low: b.l, close: b.c })));
    }
    if (cmpData) {
      series.cmp = line(0, T.accent, { lastValueVisible: true, title: S.cmp });
      const first = data[0].t;
      series.cmp.setData(cmpData.filter(b => b.t >= first).map(b => ({ time: b.t, value: b.c })));
    }
    // overlays
    const legend = [];
    if (!cmpData) {
      ['sma1', 'sma2', 'sma3', 'ema1'].forEach(id => { if (!on(id)) return; const v = (id === 'ema1' ? ema : sma)(c, P(id)[0]); series[id] = line(0, col(id)); series[id].setData(pts(data, v)); series[id]._v = v; legend.push([id, `${P(id)[0]}-${TIMEFRAMES[tf].intraday ? 'candle' : { '1d': 'day', '1w': 'week', '1mo': 'month' }[tf]} average`, col(id)]); });
      if (on('bb')) { const [n, k] = P('bb'), m = sma(c, n), sd = stdev(c, n, m);
        const u = m.map((x, i) => x == null ? null : x + k*sd[i]), l = m.map((x, i) => x == null ? null : x - k*sd[i]);
        series.bbu = line(0, col('bb'), { lineStyle: 2, lineWidth: 1 }); series.bbu.setData(pts(data, u)); series.bbu._v = u;
        series.bbl = line(0, col('bb'), { lineStyle: 2, lineWidth: 1 }); series.bbl.setData(pts(data, l)); series.bbl._v = l;
        series.bbm = line(0, col('bb'), { lineWidth: 1 }); series.bbm.setData(pts(data, m));
        legend.push(['bbu', 'Usual band, top', col('bb')], ['bbl', 'bottom', col('bb')]); }
    }
    if (on('vol')) {
      series.vol = chart.addSeries(LC.HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: 'vol', lastValueVisible: false, priceLineVisible: false }, 0);
      series.vol.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      series.vol.setData(data.map((b, i) => ({ time: b.t, value: b.v, color: (b.c >= (i ? data[i-1].c : b.o) ? T.upSoft : T.downSoft) })));
    }
    // lower panes
    let pane = 0;
    if (on('rsi')) { pane++; const v = rsi(c, P('rsi')[0]); series.rsi = line(pane, col('rsi'), { lastValueVisible: true, priceFormat: { type: 'custom', formatter: x => x.toFixed(0) } }); series.rsi.setData(pts(data, v)); series.rsi._v = v;
      [70, 30].forEach(p => series.rsi.createPriceLine({ price: p, color: T.ink, lineWidth: 1, lineStyle: 2, axisLabelVisible: false }));
      series.rsi.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) }); }
    if (on('macd')) { pane++; const [f, s, g] = P('macd'), r = macd(c, f, s, g);
      series.mh = chart.addSeries(LC.HistogramSeries, { priceLineVisible: false, lastValueVisible: false, priceFormat: { type: 'custom', formatter: x => x.toFixed(2) } }, pane);
      series.mh.setData(data.map((b, i) => r.h[i] == null ? { time: b.t } : { time: b.t, value: r.h[i], color: r.h[i] >= 0 ? T.upMid : T.downMid }));
      series.mm = line(pane, col('macd'), { lineWidth: 2 }); series.mm.setData(pts(data, r.m)); series.mm._v = r.m;
      series.ms = line(pane, '#e3a10b', { lineWidth: 1 }); series.ms.setData(pts(data, r.sg)); series.ms._v = r.sg; }
    if (on('stoch')) { pane++; const [n, s] = P('stoch'), r = stoch(data, n, s);
      series.sk = line(pane, col('stoch'), { lastValueVisible: true, priceFormat: { type: 'custom', formatter: x => x.toFixed(0) } }); series.sk.setData(pts(data, r.k)); series.sk._v = r.k;
      series.sd = line(pane, '#2e6f8e', { lineWidth: 1 }); series.sd.setData(pts(data, r.d));
      [80, 20].forEach(p => series.sk.createPriceLine({ price: p, color: T.ink, lineWidth: 1, lineStyle: 2, axisLabelVisible: false }));
      series.sk.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) }); }
    const ps = chart.panes(); ps.forEach((p, i) => p.setStretchFactor(i ? 1 : Math.max(2.4, ps.length)));

    // crossover markers
    const sig = signals(data);
    crossed = !cmpData && tf === '1d' && on('sma2') && on('sma3') ? sig.crosses.slice(-8) : []; // the arrows "Turned up" and "Turned down"
    if (crossed.length) LC.createSeriesMarkers(main, crossed.map(x => ({ time: x.t, position: x.up ? 'belowBar' : 'aboveBar', color: x.up ? T.up : T.down, shape: x.up ? 'arrowUp' : 'arrowDown', text: x.up ? 'Turned up' : 'Turned down' })));
    // the member's own buys and sells
    drawTrades = () => {
      const T = themeOpts();
      const marks = cmpData ? [] : trades.markers(data).map(x => ({ time: x.t, position: x.buy ? 'belowBar' : 'aboveBar', color: x.buy ? T.up : T.down, shape: 'circle', size: x.auto ? 0.4 : 1, text: x.text }));
      if (tradeMarks) tradeMarks.setMarkers(marks); else if (marks.length) tradeMarks = LC.createSeriesMarkers(main, marks);
    };
    tradeMarks = signBadges = null; signLines = [];
    drawTrades();
    // levels
    if (!cmpData) (levels[S.sym] || []).forEach(p => main.createPriceLine({ price: p, color: T.accent, lineWidth: 1, lineStyle: 0, axisLabelVisible: true, title: 'your line' }));

    const shape = drawShape(cmpData || S.ctype === 'ha' ? null : data, tf, T);
    drawLevels(cmpData || S.ctype === 'ha' || S.view !== 'setup' ? null : data, tf, T, shape);

    // range
    if (oldRange) chart.timeScale().setVisibleLogicalRange(oldRange); else applyRange(data, tf);

    // legend
    // At rest it names the lines; pointing at a candle adds that candle's full figures.
    const key = (cl, text) => `<i><span class="sw" style="background:${cl}"></span>${text}</i>`;
    const showLegend = at => {
      const i = Math.max(0, Math.min(data.length - 1, at ?? data.length - 1));
      const b = data[i], prev = data[i-1], ch = prev ? b.c / prev.c - 1 : 0;
      let h = `<i><b>${esc(S.sym)}</b> <span class="k">${esc(TIMEFRAMES[tf].label)} · ${esc(longDate(b.t))}</span></i>`;
      if (at != null) {
        if (!cmpData) h += `<i><span class="k">Open</span> ${num2(b.o)} <span class="k">High</span> ${num2(b.h)} <span class="k">Low</span> ${num2(b.l)} <span class="k">Close</span> ${num2(b.c)} <span class="${ch >= 0 ? 'pos' : 'neg'}">${pct(ch)}</span></i>`;
        if (b.v) h += `<i><span class="k">Shares traded</span> ${vol(b.v)}</i>`;
      }
      h += '<br>' + legend.map(([id, lab, cl]) => key(cl, `${esc(lab)} ${num2(series[id]._v[i])}`)).join('');
      if (series.rsi) h += key(col('rsi'), `Momentum (RSI) ${num2(series.rsi._v[i])}`);
      if (series.mm) h += key(col('macd'), `MACD ${num2(series.mm._v[i])} / ${num2(series.ms._v[i])}`);
      if (series.sk) h += key(col('stoch'), `Stochastic %K ${num2(series.sk._v[i])}`);
      $('legend').innerHTML = h;
    };
    const idx = new Map(data.map((b, i) => [b.t, i]));
    chart.subscribeCrosshairMove(p => showLegend(p.time ? idx.get(p.time) : undefined));
    chart.subscribeClick(p => {
      if (!drawing || !p.point || (p.paneIndex ?? 0) !== 0 || cmpData) return;
      const price = main.coordinateToPrice(p.point.y); if (price == null) return;
      const r = +price.toPrecision(price >= 100 ? 5 : 4);
      (levels[S.sym] ||= []).push(r); store.set('levels', levels);
      setDrawing(false); render(true);
    });
    showLegend();
    summary(daily, tf === '1d' ? sig : signals(daily));
    paintLive();
    if (!imported[S.sym] && !keepRange) live.refresh();
    chartRead(S.sym);
    ladderRead(S.sym);
  }
  /** Draws the one shape the chart shows today, if any, and explains it under the chart. Returns it. */
  let shapeOpen = false, shapePaint = () => {};
  function drawShape(data, tf, T) {
    const box = $('shape'), s = data && findShape(data);
    box.hidden = !s; box.innerHTML = '';
    shapePaint = () => {};
    if (!s) return null;
    if (S.shape) {
      s.lines.forEach(pts => { const l = line(0, T.shape, { lineWidth: 3, lastValueVisible: false }); l.setData(pts.map(p => ({ time: data[p.i].t, value: p.p }))); });
      const dots = line(0, T.shape, { lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 5 });
      dots.setData(s.touches.map(p => ({ time: data[p.i].t, value: p.p })));
    }
    const f = v => money(v, S.sym), X = plainShape(s, f, i => { const t = data[i].t;
      return typeof t === 'number' || t.slice(0, 4) === data[data.length - 1].t.slice(0, 4) ? when(t) : longDate(t); });
    shapePaint = () => {
      let h = `<div class="top"><div><h2><span class="sw" aria-hidden="true"></span>${esc(X.title)}</h2><p>${esc(X.text)}</p>`
        + (X.watch.length ? `<p class="watchline">${X.watch.map(w => `${esc(w.label)} <b>${esc(f(w.price))}</b>`).join(' ')}</p>` : '') + '</div>'
        + `<button type="button" data-shape="show">${S.shape ? 'Hide from chart' : 'Show on chart'}</button></div>`;
      if (shapeOpen) h += `<div class="more"><p>${esc(X.means)}</p>`
        + (s.broke ? `<p>${tf === '1d' ? 'After a shape like this breaks, the price often comes back to the line. In our tests it did so within a month about 8 times in 10, so there is no need to rush.' : 'After a shape like this breaks, the price often comes back to the line, so there is no need to rush.'}</p>` : '')
        + `<p>${esc(SHAPE_CAVEAT)}</p><p class="d">Traders call this ${esc(X.term)}. It does not change ${plans ? 'what we say about its direction' : 'the trade signal or the chart health'}.</p></div>`;
      box.innerHTML = h + `<button type="button" class="quiet" data-shape="more" aria-expanded="${shapeOpen}">${shapeOpen ? 'Show less' : 'What does this mean?'}</button>`;
    };
    shapePaint();
    return s;
  }
  /**
   * Draws the nearest price below where buyers stepped in before, and the nearest above where sellers did, over the
   * period of "My time frame". One that a line of the drawn shape already shows is left out.
   */
  let levelsOpen = false, levelsPaint = () => {};
  function drawLevels(data, tf, T, shape) {
    const box = $('steps'), span = data?.slice(-Math.round(SPANS[S.role].back * PER_DAY[tf]));
    const drawn = shape && S.shape ? shape.lines.map(l => l[l.length - 1].p) : [];
    const list = span ? findLevels(span).filter(x => !drawn.some(p => Math.abs(p - x.p) < x.near)) : [];
    levelsPaint = () => {};
    box.hidden = !list.length; box.innerHTML = '';
    if (!list.length) return;
    const last = span[span.length - 1].t;
    if (S.steps) for (const x of list) {
      const l = line(0, T.ink, { lineWidth: 1, lineStyle: 3, lastValueVisible: true });
      l.setData([{ time: span[x.turns[0]].t, value: x.p }, { time: last, value: x.p }]);
      // named where it starts: the end of the line is where the numbers of the signs are
      LC.createSeriesMarkers(l, [{ time: span[x.turns[0]].t, position: x.side > 0 ? 'belowBar' : 'aboveBar', shape: 'circle', size: 0, color: T.ink, text: x.side > 0 ? 'Buyers' : 'Sellers' }]);
    }
    const day = t => typeof t === 'number' || t.slice(0, 4) === last.slice(0, 4) ? when(t).split(',')[0] : longDate(t);
    levelsPaint = () => {
      box.innerHTML = `<ul>${list.map(x => `<li><span class="sw" aria-hidden="true"></span><span>${esc(plainLevel(x, money(x.p, S.sym), day(span[x.turns[0]].t)))}</span></li>`).join('')}</ul>`
        + (levelsOpen ? `<p>${esc(LEVEL_CAVEAT)}</p>` : '')
        + `<p><button type="button" class="quiet" data-steps="show">${S.steps ? 'Hide from chart' : 'Show on chart'}</button> <button type="button" class="quiet" data-steps="more" aria-expanded="${levelsOpen}">${levelsOpen ? 'Show less' : 'Details'}</button></p>`;
    };
    levelsPaint();
  }
  on($('steps'), 'click', e => {
    const what = e.target.closest('button')?.dataset.steps; if (!what) return;
    const back = () => $('steps').querySelector(`[data-steps="${what}"]`)?.focus({ preventScroll: true });
    if (what === 'more') { levelsOpen = !levelsOpen; levelsPaint(); back(); }
    else { S.steps = !S.steps; save(); render(true).then(back); }
  });
  /**
   * Marks the good and warning signs of the chart health where they happened, with the same numbers in a list below.
   * Picking one brings it closer and shows its lines. They are read from the candles of the main view, so only that view has them.
   */
  let signBadges = null, signLines = [], signPick = null, signList = null, crossed = [], candles = new Map(); // candles: those on the chart, by time. signList: what is drawn now, for { key, list }
  function drawSigns(r, role) {
    const box = $('signs'), key = S.sym + ':' + role.id, MOST = 4; // of each kind, as in the tab
    const seen = r && !S.cmp && S.ctype !== 'ha' && S.view === 'setup' && viewTf() === role.setup;
    const kind = d => seen ? signsOf(r, role).filter(s => s.dir === d).slice(0, MOST) : [];
    const list = [...kind(1), ...kind(-1)]; let n = 0;
    list.forEach(s => { s.n = s.marks.length ? ++n : 0; });
    if (signList?.key !== key) signPick = null;
    signList = { key, list };
    box.hidden = !list.length;
    paintSigns();
  }
  function paintSigns() {
    const list = signList?.list ?? [], T = themeOpts(), shown = S.signs ? list.filter(s => s.n) : [];
    signLines.forEach(l => { try { chart.removeSeries(l); } catch {} }); signLines = []; // a redrawn chart has already dropped them
    if (!chart || !main) return;
    const pick = shown.find(s => s.text === signPick);
    if (!signBadges && shown.length) main.attachPrimitive(signBadges = mountBadges({ up: T.up, down: T.down, bg: T.bg, font: getComputedStyle(root).fontFamily }));
    signBadges?.set(shown.flatMap(s => [...new Set(s.marks.map(m => m.t))].filter(t => candles.has(t)).map(t => ({ time: t, price: candles.get(t)[s.dir > 0 ? 'l' : 'h'], up: s.dir > 0, text: String(s.n), on: s === pick }))), crossed.map(x => ({ time: x.t, price: candles.get(x.t)[x.up ? 'l' : 'h'], up: x.up })));
    for (const m of pick?.marks ?? []) for (const [a, p, b, q] of m.lines) {
      const l = line(0, pick.dir > 0 ? T.up : T.down, { lineWidth: 2, lineStyle: 2, autoscaleInfoProvider: () => null });
      l.setData([{ time: a, value: p }, { time: b, value: q }]); signLines.push(l);
    }
    const row = s => s.n ? `<li><button type="button" data-sign="${s.n}" aria-pressed="${S.signs && s === pick}"><i>${s.n}</i><span>${esc(s.text)} <small>${esc(when(s.marks[0].t))}</small></span></button></li>` : `<li><i aria-hidden="true">–</i><span>${esc(s.text)}</span></li>`;
    const part = (d, title, cls) => { const L = list.filter(s => s.dir === d); return L.length ? `<div class="${cls}"><h3>${title}</h3><ul>${L.map(row).join('')}</ul></div>` : ''; };
    $('signs').innerHTML = `<div class="two">${part(1, 'Good signs', 'pos')}${part(-1, 'Warning signs', 'neg')}</div>`
      + (list.some(s => s.n) ? `<p>${S.signs ? 'Pick a sign to see it up close. ' : ''}<button type="button" class="quiet" data-signs="show">${S.signs ? 'Hide from chart' : 'Show on chart'}</button></p>` : '');
  }
  on($('signs'), 'click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const s = signList.list.find(x => x.n === +b.dataset.sign);
    if (s) { signPick = S.signs && signPick === s.text ? null : s.text; S.signs = true; } else S.signs = !S.signs;
    save(); paintSigns();
    if (s) reach(signPick ? s.marks : null);
    $('signs').querySelector(s ? `[data-sign="${s.n}"]` : '[data-signs]')?.focus({ preventScroll: true });
  });
  /** Brings the chart close enough to see what a sign is about, up to today, or back to the period above it. */
  function reach(marks) {
    const times = [...candles.keys()], n = times.length;
    if (!marks) { applyRange(times); return; }
    const first = Math.min(...marks.flatMap(m => [m.t, ...m.lines.map(l => l[0])]).map(t => times.indexOf(t)).filter(i => i >= 0));
    const back = Math.max(40, Math.round((n - first) * 1.25)); // a few candles more than it needs
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - back), to: n + 3 });
  }
  on($('shape'), 'click', e => {
    const what = e.target.closest('button')?.dataset.shape; if (!what) return;
    if (what === 'more') { shapeOpen = !shapeOpen; shapePaint(); $('shape').querySelector('[data-shape="more"]')?.focus({ preventScroll: true }); }
    else { S.shape = !S.shape; save(); render(true).then(() => $('shape').querySelector('[data-shape="show"]')?.focus({ preventScroll: true })); }
  });
  // ranges are in trading days; other time frames convert them to their own candle counts
  function applyRange(data, tf = viewTf()) {
    const n = Math.round(period(tf)[1] * PER_DAY[tf]);
    if (!n || n >= data.length) chart.timeScale().fitContent();
    else chart.timeScale().setVisibleLogicalRange({ from: data.length - n, to: data.length + 3 });
  }

  /* ---------- signals & summary ---------- */
  function signals(d) {
    const c = d.map(b => b.c), s50 = sma(c, 50), s200 = sma(c, 200), r = rsi(c, 14), m = macd(c, 12, 26, 9), a = atr(d, 14);
    const n = d.length - 1, crosses = [], mx = [];
    for (let i = 1; i <= n; i++) {
      if (s50[i-1] != null && s200[i-1] != null) { const was = s50[i-1] > s200[i-1], is = s50[i] > s200[i]; if (was !== is) crosses.push({ t: d[i].t, up: is }); }
      if (m.h[i-1] != null) { const was = m.h[i-1] > 0, is = m.h[i] > 0; if (was !== is) mx.push({ t: d[i].t, up: is }); }
    }
    const m20 = sma(c, 20), sd = stdev(c, 20, m20), bw = m20.map((x, i) => x == null ? null : 4*sd[i]/x);
    const bwRecent = bw.slice(-126).filter(x => x != null), pctB = m20[n] != null ? (c[n] - (m20[n] - 2*sd[n])) / (4*sd[n]) : null;
    const yr = d.slice(-252), hi = Math.max(...yr.map(b => b.h)), lo = Math.min(...yr.map(b => b.l));
    return { c: c[n], prev: c[n-1], s50: s50[n], s200: s200[n], rsi: r[n], macd: m.h[n], atr: a[n], crosses, mx, hi, lo, pctB,
      squeeze: bwRecent.length > 60 && bw[n] <= Math.min(...bwRecent) * 1.05 };
  }
  /* ---------- live price ---------- */
  const quotes = {};
  const live = watchQuotes(() => index.length && !imported[S.sym] ? [S.sym] : [], got => {
    const q = got[S.sym]; if (!q) return;
    quotes[S.sym] = q; paintLive(); ladderPaint(); decideNow(); keepCandles(q); riskRead(S.sym); companyRead();
  });
  cleanups.push(() => live.stop());
  let lastClose = null, liveLine = null;
  /** The big price: the latest one when we have it, else the last daily close. */
  function paintNow() {
    if (!lastClose) return;
    const s = S.sym, q = imported[s] ? null : quotes[s], price = q ? q.price : lastClose.price, prev = q ? q.prev : lastClose.prev, ch = prev ? price / prev - 1 : 0;
    const day = q?.at ? new Date(q.at * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) : lastClose.day;
    $('now').innerHTML = `<b>${esc(money(price, s))}</b><span class="chg ${ch >= 0 ? 'pos' : 'neg'}">${change(ch)}</span><small>${q?.open && q.at ? esc(clock(q.at)) : `${esc(when(day))} close`}</small>`;
  }
  const change = ch => `<span aria-hidden="true">${ch >= 0 ? '▲' : '▼'}</span><span class="sr-only">${ch >= 0 ? 'up' : 'down'}</span> ${pct(Math.abs(ch)).replace('+', '')}`;
  const clock = at => new Date(at * 1000).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', second: '2-digit' }) + ' ET';
  /** Marks the latest price on the chart while the market is open; the candles are closed ones only. */
  function paintLine() {
    const q = quotes[S.sym], show = main && q?.open && !imported[S.sym] && !S.cmp;
    // one price label at a time: the last closed candle's would differ from the latest price
    main?.applyOptions({ lastValueVisible: !show, priceLineVisible: !show && !S.cmp });
    if (!show) { if (liveLine) { main.removePriceLine(liveLine); liveLine = null; } return; }
    if (liveLine) liveLine.applyOptions({ price: q.price });
    else liveLine = main.createPriceLine({ price: q.price, color: themeOpts().ink, lineWidth: 1, lineStyle: 1, axisLabelVisible: true, title: 'now' });
  }
  function paintLive() { paintNow(); paintLine(); paintExtended(); }

  // A 5 minute candle closes every 5 minutes. Once one has, get the new candles and read the signal again.
  const slot = () => Math.floor((Date.now() / 1000 - 15) / 300); // 15 seconds for Yahoo to have it
  const candleSlot = {}; let openSeen = 0, gettingCandles = false;
  async function keepCandles(q) {
    const s = S.sym;
    if (q.open) openSeen = Date.now();
    candleSlot[s] ??= slot();
    // up to 10 minutes past the close, for the last candle of the day
    if (candleSlot[s] === slot() || Date.now() - openSeen > 600_000 || drawing || gettingCandles) return;
    gettingCandles = true;
    const now = slot(), view = TIMEFRAMES[viewTf()].src;
    let changed = false, viewChanged = false;
    await Promise.all(['5m', '15m', '1h'].map(async src => {
      const key = s + ':' + src, old = icache[key];
      try {
        const rows = await fetchBars(s, src);
        if (old && rows.at(-1)?.t === old.at(-1)?.t) return;
        icache[key] = rows; changed = true; if (src === view) viewChanged = true;
      } catch {}
    }));
    gettingCandles = false; candleSlot[s] = now;
    if (disposed || !changed) return;
    delete frameCache[s];
    if (s !== S.sym) return;
    await frames(s); // so the signal card does not go blank while it is read again
    if (disposed || s !== S.sym) return;
    if (viewChanged) render(true); else ladderRead(s);
  }

  /** The latest pre-market or after-hours price, under the regular one. Signals never use it. */
  function paintExtended() {
    const s = S.sym, el = $('ext'), q = imported[s] ? null : quotes[s];
    el.hidden = !q?.ext;
    if (!q?.ext) return;
    const { price, at, session } = q.ext, ch = price / q.price - 1;
    el.innerHTML = `${SESSION_NAMES[session]} <b>${esc(money(price, s))}</b> <span class="${ch >= 0 ? 'pos' : 'neg'}">${change(ch)}</span>`;
    el.title = `${extendedTime(at)}, against the ${money(q.price, s)} close. Not used in ${plans ? 'our research' : 'signals'}.`;
  }

  let factsPaint = () => {};
  onDepth($('facts'), 'facts', () => factsPaint());
  let trend = null; // the figures the headline needs, for the stock on screen
  /** The headline follows the signal, so it waits for it. Without a signal card it goes by the daily averages. */
  function paintHeadline(L) {
    if (!trend || !$('headline')) return;
    const H = L ? plainHeadline(L, trend.c, trend.s50, trend.s200) : { text: $('ladder') ? '' : plainTrend(trend.c, trend.s50, trend.s200), more: '' };
    $('headline').textContent = `${S.sym} ${H.text}`.trim();
    $('longer').textContent = H.more; $('longer').hidden = !H.more;
  }
  function summary(d, g) {
    const s = S.sym, last = d[d.length - 1], name = meta(s).n;
    trend = { c: g.c, s50: g.s50, s200: g.s200 };
    if (!$('ladder') || !frameCache[s]) paintHeadline(null); // otherwise ladderRead repaints it right away, without a blank in between
    $('subline').textContent = name === s ? s : `${name} · ${s}`;
    lastClose = { price: g.c, prev: g.prev, day: last.t };

    // key numbers: [value, plain label, plain reading, technical name]
    const v200 = g.s200 ? g.c / g.s200 - 1 : null;
    const figs = [
      v200 != null && [pct(v200), 'Against its long-term average', v200 >= 0 ? 'above it, a healthy sign' : 'below it, a weak sign', '200-day average'],
      g.rsi != null && [`${g.rsi.toFixed(0)} <em>of 100</em>`, 'Momentum', momentumWord(g.rsi), 'RSI (14)'],
      g.atr != null && [(g.atr / g.c * 100).toFixed(1) + '%', 'Typical daily move', 'how much it swings in a day', 'ATR (14) as a share of price'],
      [pct(g.c / g.hi - 1), 'From its 1-year high', `the high was ${esc(money(g.hi, s))}`, '52-week high'],
    ].filter(Boolean);
    // what stands out: [plain sentence, technical name, technical detail]
    const L = [];
    const lastX = g.crosses[g.crosses.length - 1];
    if (lastX) L.push([`The long-term direction turned ${lastX.up ? 'up' : 'down'} on ${longDate(lastX.t)}.`, lastX.up ? 'Golden cross in force' : 'Death cross in force', `50-day crossed ${lastX.up ? 'above' : 'below'} the 200-day on ${longDate(lastX.t)}.`]);
    else if (g.s200 != null) L.push([`The long-term direction is ${g.s50 > g.s200 ? 'up' : 'down'}.`, g.s50 > g.s200 ? '50-day above 200-day' : '50-day below 200-day', 'No crossover in the loaded history.']);
    if (g.rsi != null) L.push(g.rsi >= 70 ? ['It has risen fast and may need a rest.', 'Overbought', `RSI ${g.rsi.toFixed(0)} is above 70.`] : g.rsi <= 30 ? ['It has fallen fast and may bounce.', 'Oversold', `RSI ${g.rsi.toFixed(0)} is below 30.`] : ['It has not moved too far, too fast.', 'Momentum neutral', `RSI ${g.rsi.toFixed(0)}, between 30 and 70.`]);
    const lastM = g.mx[g.mx.length - 1];
    if (lastM) { const ago = d.length - 1 - d.findIndex(b => b.t === lastM.t); L.push([`Short-term momentum turned ${lastM.up ? 'up' : 'down'} on ${longDate(lastM.t)}.`, `MACD ${lastM.up ? 'bullish' : 'bearish'}`, `Crossed ${lastM.up ? 'above' : 'below'} its signal line ${ago === 0 ? 'today' : ago + ' session' + (ago > 1 ? 's' : '') + ' ago'} (${longDate(lastM.t)}).`]); }
    if (g.squeeze) L.push(['It has been unusually calm, and a bigger move often follows.', 'Bollinger squeeze', 'Band width is at a six-month low; a larger move often follows.']);
    else if (g.pctB != null && (g.pctB > 1 || g.pctB < 0)) L.push([`It is unusually ${g.pctB > 1 ? 'high' : 'low'} compared with the last month.`, g.pctB > 1 ? 'Above upper band' : 'Below lower band', 'Price closed outside the 20-day Bollinger Band.']);
    if (g.c >= g.hi * 0.98) L.push(['It is close to its highest price in a year.', 'Near 52-week high', `Within 2% of ${money(g.hi, s)}.`]);
    if (g.c <= g.lo * 1.02) L.push(['It is close to its lowest price in a year.', 'Near 52-week low', `Within 2% of ${money(g.lo, s)}.`]);
    factsPaint = () => {
      const dp = depthOf('facts');
      $('facts').innerHTML = `<div class="figs">${figs.map(([v, lab, note, tech]) => `<div class="fig"><span>${lab}</span><b>${v}</b><small>${note}${dp === 2 ? `<br>${tech}` : ''}</small></div>`).join('')}</div>`
        + (dp ? `<ul class="sig">${L.map(([p, t, x]) => `<li>${esc(p)}${dp === 2 ? `<br><span class="d"><b>${esc(t)}.</b> ${esc(x)}</span>` : ''}</li>`).join('')}</ul>` : '')
        + depthBar('facts', 'What stands out?', 'Show technical detail');
    };
    factsPaint();

    // returns
    const back = n => d.length > n ? g.c / d[d.length - 1 - n].c - 1 : null;
    const y0 = d.findLast(b => b.t < last.t.slice(0, 4) + '-01-01');
    const R = [['1 week', back(5)], ['1 month', back(21)], ['3 months', back(63)], ['This year', y0 ? g.c / y0.c - 1 : null], ['1 year', back(252)], ['3 years', back(756)]].filter(r => r[1] != null);
    const [, days, word] = period(viewTf()), own = days && d.length > days * 0.98 ? back(Math.min(days, d.length - 1)) : null, move = own ?? g.c / d[0].c - 1; // for the period on the chart, or all there is; five years of prices can be a few days short
    tabs?.say('chart', `${pct(move)} ${own == null ? `since ${d[0].t.slice(0, 4)}` : word}`, move >= 0 ? 'up' : 'down');
    tabs?.say('numbers', `${pct(g.c / g.hi - 1)} from its high`);
    const mxv = Math.max(...R.map(r => Math.abs(r[1])), 0.01);
    $('rets').innerHTML = R.map(([k, v]) => { const w = Math.abs(v) / mxv * 50; return `<div class="r"><span>${k}</span><span class="track"><span class="fill" style="${v >= 0 ? 'left:50%' : `left:${50 - w}%`};width:${w}%;background:var(${v >= 0 ? '--up' : '--down'})"></span></span><span class="v ${v >= 0 ? 'pos' : 'neg'}">${pct(v)}</span></div>`; }).join('');

    // levels
    const lv = levels[s] || [];
    $('levels').innerHTML = lv.length ? lv.map((p, i) => `<li><span>${esc(money(p, s))} <span class="d" style="color:var(--mute);font-size:13px">${pct(p / g.c - 1)} from now</span></span><button type="button" data-rm="${i}" aria-label="Remove the line at ${esc(money(p, s))}">Remove</button></li>`).join('')
      : '<li><p class="empty">Mark a price you care about, such as what you paid or where you would sell.</p></li>';
  }

  /* ---------- chart read (rules library) ---------- */
  let readFor = '', side = 0; // side: which way the signal says the price has been going
  async function chartRead(s) {
    const MKT = 'SPY', role = roleById[S.role], key = s + ':' + role.id;
    if (readFor !== key) { readFor = key; readPaint = () => {}; $('read').innerHTML = '<p class="empty">Reading the chart…</p>'; }
    let market = null;
    if (s !== MKT && index.some(x => x.s === MKT)) { try { market = await load(MKT); } catch {} }
    const src = {};
    await Promise.all([...new Set([role.setup, role.bias].map(tf => TIMEFRAMES[tf].src))].map(async k => { try { src[k] = await loadSrc(s, k); } catch {} }));
    if (disposed || s !== S.sym || role.id !== S.role) return;
    const r = readHealth(role, src, { fmt: v => money(v, s), market, marketName: MKT });
    readPaint = () => paintRead(r, role);
    readPaint();
    drawSigns(r, role);
  }
  let readPaint = () => {};
  /** The signs in plain words, the heaviest first. Two findings that read the same are one sign with two marks. */
  function signsOf(r, role) {
    const w = f => (ruleById[f.rule]?.weight || 1) * Math.abs(f.dir), by = new Map();
    for (const f of r.findings.filter(f => f.dir).sort((a, b) => w(b) - w(a))) {
      const text = plainSign(f, role.id), s = by.get(text) ?? { text, dir: Math.sign(f.dir), marks: [] };
      if (f.mark) s.marks.push(f.mark);
      by.set(text, s);
    }
    return [...by.values()];
  }
  onDepth($('read'), 'health', () => readPaint());
  on($('read'), 'click', e => { if (!e.target.closest('[data-see]')) return; S.signs = true; S.view = 'setup'; tabs?.open('chart'); go(true); });
  function paintRead(r, role) {
    const box = $('read'), dp = depthOf('health');
    if (!r?.findings.length) { tabs?.say('health', 'Not enough history'); box.innerHTML = '<p class="empty">There are not enough past prices to judge this stock for the holding time you picked. Try another one.</p>'; return; }
    const w = f => (ruleById[f.rule]?.weight || 1) * Math.abs(f.dir);
    const ev = r.findings.filter(f => f.dir).sort((a, b) => w(b) - w(a));
    const ctx = r.findings.filter(f => !f.dir);
    const signs = d => signsOf(r, role).filter(s => s.dir === d).map(s => s.text);
    const good = signs(1), bad = signs(-1), V = plainHealth(r, side);
    tabs?.say('health', V.short ?? V.title, V.tone);
    const lead = r.bias > 0 ? good[0] : r.bias < 0 ? bad[0] : null;
    let h = `<p class="stance ${V.tone}"><b>${V.title}</b></p><p class="d">Your time frame: ${esc(HOLD[role.id].toLowerCase())}</p>`;
    if (good.length + bad.length) h += `<div class="tally" aria-hidden="true">${good.length ? `<span class="g" style="flex:${good.length}"></span>` : ''}${bad.length ? `<span class="b" style="flex:${bad.length}"></span>` : ''}</div>`
      + `<p class="counts"><span class="pos">${good.length} good sign${good.length === 1 ? '' : 's'}</span><span class="neg">${bad.length} warning sign${bad.length === 1 ? '' : 's'}</span></p>`;
    if (lead && dp === 0) h += `<p class="lead1">${esc(lead)}</p>`;
    if (dp) {
      const group = (title, list, cls, mark) => list.length ? `<h3>${title}</h3><ul class="signs ${cls}">${list.slice(0, 4).map(t => `<li><span class="mk" aria-hidden="true">${mark}</span><span>${esc(t)}</span></li>`).join('')}</ul>${list.length > 4 && dp < 2 ? `<p class="d">and ${list.length - 4} smaller one${list.length > 5 ? 's' : ''} in the technical detail</p>` : ''}` : '';
      const parts = [group('Good signs', good, 'bull', '▲'), group('Warning signs', bad, 'bear', '▼')];
      h += (r.bias < 0 ? parts.reverse() : parts).join('');
    }
    if (dp === 2) {
      const item = f => `<li class="${f.dir > 0 ? 'bull' : f.dir < 0 ? 'bear' : 'ctx'}"><span class="mk" aria-hidden="true">${f.dir > 0 ? '▲' : f.dir < 0 ? '▼' : '•'}</span><span><span class="t">${esc(f.title)}</span><br><span class="d">${esc(f.detail)}</span><br><span class="rn">${esc(ruleById[f.rule]?.name || f.rule)}</span></span></li>`;
      const bulls = ev.filter(f => f.dir > 0).length;
      h += `<h3>Technical detail</h3><p class="d">${esc(r.stance)}: ${bulls} bullish and ${ev.length - bulls} bearish pieces of evidence, weighted score ${r.score > 0 ? '+' : ''}${r.score}.</p>`
        + `<ul class="sig rd">${ev.map(item).join('')}</ul>`
        + (ctx.length ? `<details><summary>Levels (${ctx.length})</summary><ul class="sig rd">${ctx.map(item).join('')}</ul></details>` : '')
        + `<p class="d">From ${RULES.length} rules learned from ${LESSON_VIDEOS} charting lessons, on ${esc(TIMEFRAMES[role.setup].label.toLowerCase())} candles, with the ${esc(TIMEFRAMES[role.bias].label.toLowerCase())} chart above them. News, earnings and analyst views are not in it yet.</p>`;
    }
    box.innerHTML = h + (dp && tabbed && signsOf(r, role).some(s => s.marks.length) ? '<p><button type="button" class="quiet" data-see>See them on the chart</button></p>' : '') + depthBar('health', 'See the signs', 'Show technical detail');
  }

  /* ---------- time frame ladder: trade signal, explanation, suggested role ---------- */
  let planLines = [];
  const RULE_SRC = id => (ruleById[id]?.sources || []).filter(x => x[0] === 'b').slice(0, 3).join(', ');
  async function frames(sym) {
    if (frameCache[sym]) return frameCache[sym];
    const src = {};
    await Promise.all(['1d', '1h', '15m', '5m'].map(async k => { try { src[k] = await loadSrc(sym, k); } catch {} }));
    const fr = {};
    for (const tf of Object.keys(TIMEFRAMES)) fr[tf] = readFrame(barsFor(tf, src), tf);
    return frameCache[sym] = { fr, sg: src['1d'] ? suggestRole(fr, src['1d']) : null, daily: src['1d'] };
  }
  let ladderPaint = () => {}, decideNow = () => {};
  onDepth($('ladder'), 'signal', () => ladderPaint());
  /** An owner's own numbers: gain or loss so far, the price to watch, and the next price it may reach. */
  function ownerPrices(A, pos, price, row, f, odds, chance) {
    const cls = v => v >= 0 ? 'aim' : 'stop', per = v => `${f(Math.abs(v))} a share`;
    let h = '';
    if (A.gain != null) h += row(`You paid ${esc(f(pos.paid))}`, A.gain >= 0 ? `Up ${pct(A.gain).slice(1)}` : `Down ${pct(-A.gain).slice(1)}`, per(price - pos.paid), cls(A.gain));
    if (pos.shares) h += row(`Your ${esc(shareWords(pos.shares))}`, f(pos.shares * price), pos.paid ? `${price >= pos.paid ? 'gain' : 'loss'} of ${f(Math.abs(price - pos.paid) * pos.shares)}` : '');
    if (A.exit != null) h += row('Price to watch', f(A.exit), pct(A.exit / price - 1), 'stop', chance(odds, odds?.stop));
    if (A.aim != null) h += row(A.key === 'trim' ? 'It has turned back near' : 'Could rise to', f(A.aim), pct(A.aim / price - 1), 'aim', chance(odds, odds?.aim));
    return h && `<dl class="prices">${h}</dl>`;
  }
  /** Puts new HTML in a box. When only words and numbers changed, it swaps just those, so focus, selected text and open tips stay. */
  function refill(box, html) {
    const t = document.createElement('template'); t.innerHTML = html;
    const swaps = [], same = (a, b) => {
      if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName || a.childNodes.length !== b.childNodes.length) return false;
      if (a.nodeType === 3) { if (a.data !== b.data) swaps.push(() => { a.data = b.data; }); return true; }
      if (['depth', 'role', 'do'].some(k => a.dataset?.[k] !== b.dataset?.[k]) || a.disabled !== b.disabled) return false;
      for (const k of ['class', 'style']) if (a.getAttribute(k) !== b.getAttribute(k)) swaps.push(() => { a.setAttribute(k, b.getAttribute(k) ?? ''); });
      return [...a.childNodes].every((x, i) => same(x, b.childNodes[i]));
    };
    const now = [...box.childNodes], next = [...t.content.childNodes];
    if (now.length && now.length === next.length && now.every((x, i) => same(x, next[i]))) swaps.forEach(x => x()); else box.innerHTML = html;
  }
  /** The price shown at the top of the page, or the last closed candle's when there is no newer one. */
  const priceNow = (sym, fallback) => (imported[sym] ? null : quotes[sym]?.price) ?? fallback;
  /** An owner's advice with their gain at the latest price. The advice itself still goes by closed candles. */
  const atNow = (A, pos, now) => A && pos?.owns && pos.paid && now ? { ...A, gain: now / pos.paid - 1 } : A;
  function paintLadder(L, role, fr, sg, showPlan, f, A, pos, daily) {
    const now = priceNow(S.sym, fr[role.trigger]?.close ?? fr[role.setup]?.close ?? fr[role.bias]?.close);
    if (plans) { paintFacts(L, role, fr, f, pos, daily, now); return; }
    A = atNow(A, pos, now);
    const dp = depthOf('signal'), owns = !!pos?.owns, checks = plainChecks(L), buy = L.side > 0, p = L.plan;
    const mark = ok => ok === true ? '✓' : ok === false ? '✕' : '·', state = ok => ok === true ? 'yes' : ok === false ? 'no' : 'na';
    const passed = checks.filter(c => c.ok).length;
    const row = (label, value, note = '', cls = '', odds = '') => `<div class="${cls}"><dt>${label}</dt><dd>${esc(value)}${note ? ` <small>${esc(note)}</small>` : ''}</dd>${odds && `<dd class="odds">${esc(odds)}</dd>`}</div>`;
    const atEntry = L.state === 'signal' && buy, away = v => pct(v / (atEntry ? p.entry : now) - 1);
    // tested on US stocks and funds only, so not for imported prices or crypto
    const tested = !imported[S.sym] && !S.sym.endsWith('-USD'), within = AHEAD[L.role]?.words;
    const odds = showPlan && tested ? priceChances({ price: now, aim: p.targets[0], stop: p.invalidation, side: L.side, daily, role: L.role }) : null;
    const ownOdds = owns && tested && A?.exit != null ? priceChances({ price: now, aim: A.aim, stop: A.exit, side: 1, daily, role: L.role, owner: true }) : null;
    const chance = (o, v) => o ? `${chanceWords(v)} chance ${o.aim != null ? 'it gets here first' : `within ${within}`}` : '';
    /** How far ahead the chances look, and with `full` what they are based on. */
    const chanceNote = (o, test, full) => {
      const both = o?.aim != null, ahead = both ? `These chances look ahead ${within}.${o.neither >= 0.025 ? ` ${chanceWords(o.neither)} chance it reaches neither price by then.` : ''}` : '';
      const basis = `${both ? 'They go by how far away each price is' : 'This chance goes by how far away the price is'} and how much ${esc(S.sym)} usually moves, not by the signal. In ${test.cases.toLocaleString('en-US')} past cases, chances like ${both ? 'these' : 'this'} were usually right to within ${test.within} points.`;
      const text = o ? [ahead, full ? basis : ''].filter(Boolean).join(' ') : '';
      return text && `<p class="d">${text}</p>`;
    };
    const prices = () => '<dl class="prices">' + row(atEntry ? 'Buy around' : 'Price now', f(atEntry ? p.entry : now))
      + (p.targets.length ? row(buy ? 'Aim for' : 'Could fall to', f(p.targets[0]), away(p.targets[0]), 'aim', chance(odds, odds?.aim)) : '')
      + row(buy ? owns ? 'Sell the new shares below' : 'Get out if it drops below' : 'Wrong if it rises above', f(p.invalidation), away(p.invalidation), 'stop', chance(odds, odds?.stop)) + '</dl>'
      // an owner has just read what the chances are based on, next to their own prices
      + chanceNote(odds, CHANCE_TEST, !ownOdds);

    const W = owns ? weightAdvice(S.sym, holdings.weight(S.sym)) : null;
    const fall = belowAdvice(L, A, pos, { plan: !!showPlan, help: !imported[S.sym], heavy: !!W?.heavy }), under = fall.steps.filter(s => now < s.price).pop();
    // the price can fall through the get-out price before the candle closes: stop saying "buy" right away
    const off = !!under && buy && L.state === 'signal';

    // level 0: the answer
    const V = off ? { tone: 'wait', icon: '◷', title: owns ? 'Hold, do not add' : 'Wait, do not buy yet', text: 'The price just fell too far for the buy signal. We read the chart again every five minutes.' } : A || plainVerdict(L);
    const X = off ? null : explainSignal(V.title);
    const verdict = `<div class="verdict ${V.tone}"><span class="ic" aria-hidden="true">${V.icon}</span><b>${esc(V.title)}${X?.short ? `<small>${esc(X.short)}</small>` : ''}</b>`
      + (X ? `<button type="button" class="ask" data-ask aria-expanded="false" aria-label="What does this mean?"><span aria-hidden="true">?</span></button><div class="tipbox" role="status"><p><b>What it means</b>${esc(X.means)}</p><p><b>What you can do</b>${esc(X.todo)}</p></div>` : '') + '</div>'
      + `<p class="sum">${esc(V.text)}</p>`;
    let act = ''; // the prices to act on
    if (owns) act += ownerPrices(A, pos, now, row, f, ownOdds, chance) + chanceNote(ownOdds, OWNER_TEST, dp > 0);
    const lower = buy && L.poi && ['wait-pullback', 'wait-trigger'].includes(L.state) ? L.state === 'wait-pullback' ? 'Lower price, if it dips' : `Better price to ${owns ? 'buy more' : 'buy'}` : '';
    // Nothing to buy means no prices to act on, and an owner who is not waiting to buy more has their own prices, which say it all.
    const general = A && !owns && !buy ? '' : owns && L.state !== 'wait-pullback' && L.state !== 'wait-trigger' ? '' : L.state === 'signal' && p ? off ? '' : 'plan' : lower && 'lower';
    if (general === 'plan') act += prices();
    if (general === 'lower') act += '<dl class="prices">' + row(lower, `${f(L.poi.lo)} to ${f(L.poi.hi)}`) + '</dl>';
    const underText = under ? `<b>It is now below ${esc(f(under.price))}: ${esc(under.title.charAt(0).toLowerCase() + under.title.slice(1))}.</b> ${esc(under.text)}` : '';
    const buyLine = under ? '' : budgetAdvice(p ? { ...L, plan: { ...p, entry: now } } : L, A, pos, f);
    let notes = '';
    if (buyLine) notes += `<p class="say">${esc(buyLine)}</p>`;
    if (W) notes += W.heavy ? `<p class="say warn"><b>Check your mix.</b> ${esc(W.text)}</p>` : `<p class="d">${esc(W.text)}</p>`;
    const pips = checks.length && (!A || L.side) ? `<p class="pips"><span class="row" aria-hidden="true">${checks.map(c => `<i class="${state(c.ok)}"></i>`).join('')}</span>${passed} of ${checks.length} ${A && L.side ? (buy ? 'buy ' : 'warning ') : ''}checks passed</p>` : '';

    // level 1: the reasons, in everyday words
    let own = '', why = '', falls = '', views = '';
    if (dp) {
      if (A?.note) own += `<p class="d">${esc(A.note)}</p>`;
      if (owns && A.gain != null && A.exit != null) own += `<p class="d">If you sold at ${esc(f(A.exit))}, you would be ${gainWords(A.exit / pos.paid - 1)}${Math.abs(A.exit / pos.paid - 1) < 0.0005 ? '' : ' on what you paid'}${pos.shares ? `, a ${A.exit >= pos.paid ? 'gain' : 'loss'} of ${esc(f(Math.abs(A.exit - pos.paid) * pos.shares))}` : ''}.</p>`;
      if (owns && A.gain != null && A.gain < -0.6) own += '<p class="d">Does that loss look wrong? If the stock split after you bought it, divide the price you paid by the split.</p>';
      if (checks.length) why = `<ul class="checks">${checks.map(c => `<li class="${state(c.ok)}"><span class="mk" aria-hidden="true">${mark(c.ok)}</span><span><b>${c.name}</b><span class="sr-only"> (${c.ok ? 'passed' : c.ok === false ? 'not passed' : 'not checked yet'})</span><br>${esc(c.text)}</span></li>`).join('')}</ul>`;
      if (showPlan && !off && (owns || L.state !== 'signal')) falls += `<h3>${owns && buy ? 'If you buy more' : L.state === 'poor-rr' || L.state === 'signal' ? 'The prices behind this' : 'If it goes ahead'}</h3>` + prices();
      if (showPlan && !off && p.rr != null) falls += `<p class="d">For every $1 at risk, the possible gain is about $${p.rr.toFixed(2)}.</p>`;
      if (fall.steps.length) falls += `<h3>If the price falls</h3><ul class="falls">${fall.steps.map(s => `<li><span>Below <b>${esc(f(s.price))}</b></span><strong>${esc(s.title)}</strong><p>${esc(s.text)}</p></li>`).join('')}</ul><p class="d">${esc(fall.test)} A sudden drop can go straight past these prices.</p>`;
      views += `<h3>Three views of the price</h3><ul class="views">${['bias', 'setup', 'trigger'].map(k => { const x = fr[role[k]];
        return `<li><span>${VIEW_NAMES[k]} <small>${esc(TIMEFRAMES[role[k]].label.toLowerCase())}</small></span><span class="${x?.ok ? { up: 'pos', down: 'neg', range: 'd' }[x.trend] : 'd'}">${x?.ok ? { up: '▲ ', down: '▼ ', range: '' }[x.trend] + TREND_WORDS[x.trend] : 'not enough data'}</span></li>`; }).join('')}</ul>`;
      if (sg?.best) { const b = sg.best.role;
        views += b.id === S.role ? '<p class="d">This time frame has suited this stock best.</p>'
          : `<p class="d">This stock has been easier to read over <b>${esc(HOLD[b.id].toLowerCase())}</b>. <button type="button" class="quiet" data-role="${b.id}">Try it</button></p>`; }
    }
    let h = tabbed
      ? `<div class="whycols"><div>${X ? `<h3>What it means</h3><p>${esc(X.means)}</p><h3>What you can do</h3><p>${esc(X.todo)}</p>` : `<p>${esc(V.text)}</p>`}${notes}${own}</div>`
        + `<div>${act && '<h3>The prices to know</h3>' + act}${falls}</div><div>${checks.length ? '<h3>What we checked</h3>' : ''}${pips}${why}${views}</div></div>`
      : verdict + act + (underText && `<p class="say warn">${underText}</p>`) + notes + pips + own + why + falls + views;

    // level 2: the technical read
    if (dp === 2) {
      const T = ladderWords(L, f);
      h += `<h3>Technical detail</h3><p class="d"><b>${esc(T.title)}.</b> ${esc(T.summary)}</p>`;
      if (showPlan) h += `<dl class="plan"><div><dt>${L.state === 'signal' ? 'Entry' : 'Price now'}</dt><dd>${esc(f(L.state === 'signal' ? p.entry : now))}</dd></div>`
        + `<div><dt>Invalidation</dt><dd>${esc(f(p.invalidation))} <span class="d">${(p.riskPct * 100).toFixed(1)}%</span></dd></div>`
        + `<div><dt>Target${p.targets.length > 1 ? 's' : ''}</dt><dd>${p.targets.length ? p.targets.map(x => esc(f(x))).join(', ') : '–'}</dd></div>`
        + `<div><dt>Reward to risk</dt><dd>${p.rr != null ? p.rr.toFixed(1) + ' to 1' : '–'}</dd></div></dl>`;
      h += `<ul class="rungs">${['bias', 'setup', 'trigger'].map(k => { const x = fr[role[k]], name = k[0].toUpperCase() + k.slice(1);
        const read = !x?.ok ? x?.reason || 'no data' : { up: 'uptrend', down: 'downtrend', range: 'range' }[x.trend] + (x.clarity != null ? `, ${Math.round(x.clarity * 100)}% of breaks held` : '');
        return `<li><span class="k">${name}</span><span>${esc(TIMEFRAMES[role[k]].label)}</span><span class="d">${esc(read)}</span></li>`; }).join('')}</ul>`;
      h += `<ul class="sig rd why">${L.why.map(w => `<li class="${w.ok === true ? 'bull' : w.ok === false ? 'bear' : 'ctx'}"><span class="mk" aria-hidden="true">${w.ok === true ? '✓' : w.ok === false ? '✗' : '•'}</span><span><span class="d">${esc(w.text)}</span><br><span class="rn">${esc(ruleById[w.rule]?.name || w.rule)}${RULE_SRC(w.rule) ? ' · ' + esc(RULE_SRC(w.rule)) : ''}</span></span></li>`).join('')}</ul>`;
      const lv = fr[role.bias]?.ok ? fr[role.bias].levels.slice(0, 4) : [];
      if (lv.length) h += `<p class="d"><b>Strongest ${esc(TIMEFRAMES[role.bias].label.toLowerCase())} levels</b> (of 5: turning point, rejections, both roles, sharp move, recent): ${lv.map(l => `${esc(f(l.price))} (${l.score})`).join(', ')}.</p>`;
      if (sg?.best) h += `<p class="d">Suits <b>${esc(sg.best.role.name.toLowerCase())}</b> best: ${esc(sg.best.reasons.join(', '))}; moves ${(sg.atrPct * 100).toFixed(1)}% a day.</p>`;
      h += '<p class="d">Signals use closed candles only. Earnings, news and analyst views are not in them yet.</p>';
    }
    if (tabbed) paintAnswer();
    paintMeans();
    refill($('ladder'), h + depthBar('signal', 'Why?', 'Show technical detail') + '<p class="fine">Based on price patterns only. Not financial advice.</p>');

    /** "What this means for you": all of it line by line, each with its reasons. */
    function paintMeans() {
      if (!tested || !daily?.length) { means.show(null); return; }
      means.show({ ...known(L, role, fr, f, daily, now), A, pos, title: X?.short || V.title, tone: V.tone, weight: owns ? holdings.weight(S.sym) : null, heavy: !!W?.heavy,
        fall: owns && market ? readMix([{ s: S.sym, part: 1, daily }], market)?.fall ?? null : null });
    }

    /** The band on top of the page: what to do, why in a sentence, and the prices to act on. */
    function paintAnswer() {
      const marks = [], add = (label, at, cls, o, v, note = away(at)) => marks.push({ label, at, cls, value: esc(f(at)), note: esc(note), odds: esc(chance(o, v)) });
      if (owns && A.exit != null) add('Price to watch', A.exit, 'stop', ownOdds, ownOdds?.stop, pct(A.exit / now - 1));
      if (owns && A.aim != null) add(A.key === 'trim' ? 'It has turned back near' : 'Could rise to', A.aim, 'aim', ownOdds, ownOdds?.aim, pct(A.aim / now - 1));
      // a falling stock has no price to buy or sell at, but the two prices behind its warning show how far it could go each way
      if (general === 'plan' && !owns || showPlan && !off && !buy && !marks.length) {
        if (p.targets.length) add(buy ? 'Aim for' : 'Could fall to', p.targets[0], 'aim', odds, odds?.aim);
        add(buy ? 'Get out if it drops below' : 'Wrong if it rises above', p.invalidation, 'stop', odds, odds?.stop);
      }
      if (general === 'lower') marks.push({ label: lower, at: (L.poi.lo + L.poi.hi) / 2, cls: '', value: `${esc(f(L.poi.lo))} to ${esc(f(L.poi.hi))}`, note: '', odds: '' });
      marks.sort((a, b) => a.at - b.at);
      // The shorter holding times look a week ahead, once we know whether a report comes in it.
      const days = L.role === 'day' || L.role === 'short', week = days ? risk.week(S.sym) : null, three = tested && daily?.length ? readRisk(daily, now) : null;
      const range = week ? { ...week, name: 'a week' } : three ? { low: three.low, high: three.high, name: 'three months' } : null;
      const H = trend ? plainHeadline(L, trend.c, trend.s50, trend.s200) : { text: '', more: '' }, period = L.state !== 'no-data' && `${V.title} ${V.text}`.includes('over the last');
      const help = !!pos?.owns && isFalling(A) && !imported[S.sym], mail = alerts.state();
      $('answer').className = 'answer ' + V.tone;
      refill($('answer'), answerHtml({
        sym: esc(S.sym), icon: A?.key === 'trim' ? '$' : V.icon, hold: esc(HOLD[role.id].toLowerCase()), title: esc(X?.short || V.title), tip: X && { means: esc(X.means), todo: esc(X.todo) },
        lines: [X?.short ? `<b>${esc(V.title)}.</b>` : '', H.text && !period ? `${esc(S.sym)} ${esc(H.text)}.` : '', esc(V.text), esc(H.more)],
        warn: underText || (W?.heavy ? `<b>Check your mix.</b> ${esc(W.text)}` : ''),
        acts: [help && { do: 'decide', label: 'Help me decide' }, partsState && { do: 'parts', label: partsState.label }, { do: 'why', label: 'Why?' },
          S.role === 'long' && rating?.letter && { do: 'company', label: `Company rating: ${rating.letter}` },
          mail.can && { do: 'email', label: mail.on ? '<span aria-hidden="true">🔔</span> Emails are on' : 'Email me when it is time to act', busy: mail.busy }].filter(Boolean)
          .sort((a, b) => (partsState?.due && b.do === 'parts') - (partsState?.due && a.do === 'parts')),
        own: !pos && holdings.ready(), now, nowText: esc(f(now)), marks, range, ahead: marks.some(m => m.odds) ? within : '', money: v => esc(risk.about(v)),
      }));
      tabs.say('why', checks.length ? `${passed} of ${checks.length} checks passed` : 'Not enough history');
      tabs.say('decide', '4 questions');
      tabs.say('yours', !pos ? 'Do you own it?' : !owns ? 'Not owned' : A?.gain != null ? `${A.gain >= 0 ? 'Up' : 'Down'} ${pct(Math.abs(A.gain)).slice(1)}` : 'You own it', A?.gain != null ? A.gain >= 0 ? 'up' : 'down' : '');
    }
  }
  /** Everything known about the stock on screen that is the same for every member, as readMeans in means.js takes it. */
  function known(L, role, fr, f, daily, now) {
    const sym = S.sym, q = quotes[sym], a = about[sym] ?? {}, info = a.info, reports = risk.reports(sym);
    // today's price as a candle of its own, so that a move of today counts too
    const day = q?.at ? new Date(q.at * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) : '', live = day > daily[daily.length - 1].t ? [...daily, { t: day, c: q.price }] : daily;
    return {
      sym, L, now, daily, live, bias: fr[role.bias], fundItself: q?.fund === true, market, info, fund: a.fund,
      drop: market ? compareDrop(daily, market, L.role, groupOf(sym)) : null, groupState: info === undefined || info === null || info.failed.includes('industry') ? 'failed' : '', rating: rating?.letter ? rating : null, compared: compared?.kind === 'standard' && !rating?.letter ? null : compared, // no comparisons once the rating is too old to show
      ride: readRisk(daily, now), week: risk.week(sym), earnings: reports ? earningsMove(daily, reports.past) : null, next: reports?.next ?? null,
      exact: f, about: risk.about,
    };
  }
  /** The prices behind today's in the picture on top, as far back as the time frame looks. */
  function pastOf(sym, role, daily) {
    const S = SPANS[role], bars = S.bars && icache[sym + ':15m'];
    if (!bars?.length) return daily.slice(-S.back);
    // the times are shifted to New York, so a day changes where the date does
    const day = b => Math.floor(b.t / 86400), first = [...new Set(bars.map(day))].slice(-S.back)[0];
    return bars.filter(b => day(b) >= first).map(b => ({ t: new Date(b.t * 1000).toISOString().slice(0, 10), c: b.c }));
  }
  /** Where members write their own plans: the facts for the page around the chart (plan-page.tsx), and every reason in its tab. */
  function paintFacts(L, role, fr, f, pos, daily, now) {
    const sym = S.sym, V = factVerdict(L), basic = !!imported[sym] || sym.endsWith('-USD'); // no company, and our tests do not cover it
    const gain = pos?.owns && pos.paid && now ? now / pos.paid - 1 : null;
    // a "Buy in parts" plan started in the version with signals goes on here, and nothing else on the page shows it
    tabs.say('yours', partsState?.plan || (!pos ? 'Do you own it?' : !pos.owns ? 'Not owned' : gain != null ? `${gain >= 0 ? 'Up' : 'Down'} ${pct(Math.abs(gain)).slice(1)}` : 'You own it'), !partsState?.plan && gain != null ? gain >= 0 ? 'up' : 'down' : '');
    if (!daily?.length) { means.show(null); return; }
    const x = known(L, role, fr, f, daily, now);
    means.show(basic ? null : { ...x, pos: null, weight: null, heavy: false, fall: null, title: V.title, tone: V.tone });
    hold.onFacts?.({ ...x, past: pastOf(sym, role.id, daily), outlook: basic ? null : readOutlook(role.id, daily, now, risk.calendar(sym)), name: meta(sym).n, pos, answered: holdings.ready(), basic, own: !!imported[sym], loading: !basic && x.info === undefined });
  }
  async function ladderRead(sym) {
    const box = $('ladder'); if (!box) return;
    if (!frameCache[sym]) {
      ladderPaint = decideNow = () => {}; box.innerHTML = '<p class="empty">Checking this stock…</p>';
      if (plans) hold.onFacts?.(null);
      if (tabbed) { $('answer').className = 'answer'; $('answer').innerHTML = `<div class="what"><h1>Checking ${esc(sym)}…</h1></div>`; tabs.say('why', 'Checking…'); }
    }
    const { fr, sg, daily } = await frames(sym);
    if (disposed || sym !== S.sym) return;
    const role = roleById[S.role], f = v => money(v, sym);
    const L = readLadder({ bias: fr[role.bias], setup: fr[role.setup], trigger: fr[role.trigger] }, role, { fmt: f });
    // two charts can give the same target to the cent; show it once
    if (L.plan) L.plan.targets = L.plan.targets.filter((x, i, a) => a.findIndex(y => f(y) === f(x)) === i);
    if (side !== L.side) { side = L.side; readPaint(); }
    paintHeadline(L);
    const showPlan = L.plan && ['signal', 'poor-rr', 'wait-trigger'].includes(L.state);
    const pos = holdings.get(sym), A = plans ? null : adviseFor(L, { bias: fr[role.bias], setup: fr[role.setup], trigger: fr[role.trigger] }, pos, f);
    ladderPaint = () => sym === S.sym && paintLadder(L, role, fr, sg, showPlan, f, A, pos, daily);
    ladderPaint();
    decideNow = () => { if (sym === S.sym) decideRead(sym, A, pos, fr, role); };
    decideNow();
    const price = quotes[sym]?.price ?? fr[role.trigger]?.close;
    parts.show(imported[sym] || !price ? null : { sym, now: price, amount: pos?.budget ?? null, rising: L.side > 0, offer: !plans && offerParts(L, A, role.id) });
    riskRead(sym);
    aboutRead(sym);
    // draw the plan on the chart
    planLines.forEach(l => { try { main && main.removePriceLine(l); } catch {} });
    planLines = [];
    if (plans) { drawMarks(pos); return; }
    if (A && main && !S.cmp) {
      // lines that fit the reader: an owner's exit and price paid, or the plan for a first buy
      const T = themeOpts(), p = showPlan ? L.plan : null;
      const mark = (price, color, title) => planLines.push(main.createPriceLine({ price, color, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title }));
      const exit = pos.owns ? A.exit : L.side > 0 && p ? p.invalidation : null, aim = pos.owns ? A.aim : L.side > 0 && p ? p.targets[0] : null;
      if (exit != null) mark(exit, T.down, pos.owns ? 'price to watch' : 'exit if wrong');
      if (aim != null) mark(aim, T.up, 'could rise to');
      if (pos.owns && pos.paid) mark(pos.paid, T.accent, 'you paid');
    } else if (showPlan && main && !S.cmp) {
      const T = themeOpts(), p = L.plan;
      planLines.push(main.createPriceLine({ price: p.invalidation, color: T.down, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: 'exit if wrong' }));
      p.targets.slice(0, 2).forEach((x, i) => planLines.push(main.createPriceLine({ price: x, color: T.up, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: 'target ' + (i + 1) })));
    }
  }
  /** The member's own prices on the chart: what they paid and what they asked us to watch. */
  let marks = [];
  function drawMarks(pos) {
    if (!main || S.cmp) return;
    const T = themeOpts(), mark = (price, title) => planLines.push(main.createPriceLine({ price, color: T.accent, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title }));
    if (pos?.owns && pos.paid) mark(pos.paid, 'you paid');
    marks.forEach(m => mark(m.price, m.title));
  }
  /** The company rating. Imported prices and crypto have no company behind them. */
  function companyRead() {
    const s = S.sym, q = quotes[s];
    company.show(imported[s] || s.endsWith('-USD') ? null : { sym: s, role: S.role, fund: q ? q.fund : null, newer: about[s]?.info?.newer });
  }
  /** The "How bumpy is it?" and "Coming up" cards. They were tested on US stocks only, so not for imported prices or crypto. */
  async function riskRead(sym) {
    const daily = imported[sym] || sym.endsWith('-USD') ? null : await load(sym).catch(() => null);
    if (disposed || sym !== S.sym) return;
    const q = quotes[sym], pos = holdings.get(sym);
    risk.show(!daily?.length ? null : { sym, daily, price: q?.price ?? daily[daily.length - 1].c, shares: pos?.owns && pos.shares || null, fund: q ? q.fund : null, money: v => money(v, sym) });
  }
  /** Offers "Help me decide" when a stock they own is falling, and keeps its figures up to date. */
  async function decideRead(sym, A, pos, fr, role) {
    if (plans || !pos?.owns || !isFalling(A) || imported[sym]) { decide.show(null); return; }
    const [daily, market] = await Promise.all([load(sym), load('SPY')].map(p => p.catch(() => null)));
    if (disposed || sym !== S.sym || role.id !== S.role) return;
    const now = priceNow(sym, fr[role.trigger].close);
    decide.show({ sym, pos, price: now, now, gain: atNow(A, pos, now).gain, drop: compareDrop(daily, market, role.id, groupOf(sym)), weight: holdings.weight(sym), idea: thinkAgainPrice({ bias: fr[role.bias], setup: fr[role.setup] }, Math.min(fr[role.trigger].close, now)) });
  }
  async function regimeRead() {
    const el = $('regime'); if (!el) return;
    let qqq = null, spy = null;
    try { if (index.some(x => x.s === 'QQQ')) qqq = await load('QQQ'); } catch {}
    try { if (index.some(x => x.s === 'SPY')) spy = await load('SPY'); } catch {}
    if (disposed) return;
    const r = marketRegime(qqq, spy), parts = [], M = plainMarket(r);
    if (r.timing) parts.push(`Nasdaq (QQQ) ${r.timing.side > 0 ? 'above' : 'below'} its 21-day EMA for ${r.timing.run} close${r.timing.run > 1 ? 's' : ''}`);
    if (r.trend) parts.push(`S&P 500 (SPY) ${r.trend.above ? 'above' : 'below'} its 200-day average`);
    el.hidden = !parts.length;
    el.className = 'regime ' + (r.tone > 0 ? 'up' : r.tone < 0 ? 'down' : '');
    el.innerHTML = `<summary>Market lately: <b>${M.word}</b></summary><p>${esc(M.text)}</p><p class="d">${esc(parts.join('; '))}.</p>`;
  }

  /* ---------- events ---------- */
  function setDrawing(v) { drawing = v; $('draw').setAttribute('aria-pressed', v); $('box').classList.toggle('drawing', v); $('hint').textContent = v ? 'Click the chart at the price you want to mark. Press Esc to cancel.' : ''; }
  const go = (keep) => { save(); buildControls(); render(keep); };
  /** Opens a ticker after checking that it has prices; returns false if it has none. */
  async function openSym(sym) {
    sym = String(sym || '').trim().toUpperCase();
    if (!sym || sym === S.sym) { buildControls(); return true; }
    if (!imported[sym] && !TICKER.test(sym)) { $('hint').textContent = `"${sym}" is not a ticker symbol.`; buildControls(); return false; }
    $('hint').textContent = `Loading ${sym}…`;
    try { await load(sym); } catch (e) { if (!disposed) { $('hint').textContent = e.message; buildControls(); } return false; }
    if (disposed) return false;
    $('hint').textContent = '';
    if (tabs?.current() === 'decide') tabs.open('chart'); // it was about the other stock
    S.sym = sym; showRole(plan); if (S.cmp === S.sym) S.cmp = '';
    if (location.hash.slice(1) !== sym) history.replaceState(null, '', location.pathname + '#' + encodeURIComponent(sym));
    go(); return true;
  }
  async function openCmp(sym) {
    sym = String(sym || '').trim().toUpperCase();
    if (sym === S.cmp) { buildControls(); return; }
    if (sym) {
      if (sym === S.sym) { $('hint').textContent = 'Pick a different ticker to compare with.'; buildControls(); return; }
      if (!imported[sym] && !TICKER.test(sym)) { $('hint').textContent = `"${sym}" is not a ticker symbol.`; buildControls(); return; }
      try { await load(sym); } catch (e) { if (!disposed) { $('hint').textContent = e.message; buildControls(); } return; }
      if (disposed) return;
      $('hint').textContent = '';
    }
    S.cmp = sym; go(true);
  }

  /** Type-ahead ticker box: searches as you type, arrow keys and Enter pick, Enter on plain text opens it. */
  function combo(input, list, onPick) {
    let items = [], active = -1, timer = 0, seq = 0;
    const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); active = -1; };
    const paint = () => {
      list.innerHTML = items.map((m, i) => `<li id="${list.id}-${i}" role="option" aria-selected="${i === active}" data-i="${i}"><b>${esc(m.s)}</b><span>${esc(m.n)}</span><em>${esc(m.x || '')}</em></li>`).join('');
      list.hidden = !items.length; input.setAttribute('aria-expanded', String(!!items.length));
      if (active >= 0) input.setAttribute('aria-activedescendant', `${list.id}-${active}`); else input.removeAttribute('aria-activedescendant');
    };
    async function search(q) {
      const my = ++seq, Q = q.toUpperCase();
      const own = Object.keys(imported).filter(k => k.startsWith(Q)).map(k => ({ s: k, n: 'Imported file', x: 'CSV' }));
      let found = [];
      try { const r = await fetch('/api/search?q=' + encodeURIComponent(q)); if (r.ok) found = await r.json(); } catch {}
      if (my !== seq || disposed || document.activeElement !== input) return;
      found.forEach(m => rememberName(m.s, m.n));
      items = [...own, ...found.filter(m => !own.some(o => o.s === m.s))];
      active = items.length && items[0].s === Q ? 0 : -1;
      paint();
    }
    const pick = v => { seq++; clearTimeout(timer); close(); input.blur(); onPick(v); };
    on(input, 'input', () => {
      clearTimeout(timer); const q = input.value.trim();
      if (!q) { seq++; items = []; close(); return; }
      timer = setTimeout(() => search(q), 180);
    });
    on(input, 'keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!items.length) return; e.preventDefault();
        const n = items.length + 1; // the extra slot is "nothing picked": Enter then opens what was typed
        active = ((active + 1 + (e.key === 'ArrowDown' ? 1 : -1)) % n + n) % n - 1; paint();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        pick(active >= 0 ? items[active].s : input.value);
      } else if (e.key === 'Escape') {
        seq++; close(); input.blur();
      }
    });
    on(list, 'mousedown', e => { e.preventDefault(); const li = e.target.closest('li'); if (li) pick(items[+li.dataset.i].s); });
    on(input, 'focus', () => input.select());
    on(input, 'blur', () => { seq++; clearTimeout(timer); close(); setTimeout(() => { if (!disposed && document.activeElement !== input) buildControls(); }, 0); });
  }
  combo($('sym'), $('symlist'), openSym);
  combo($('cmp'), $('cmplist'), openCmp);
  on($('cmpx'), 'click', () => openCmp(''));
  const setRole = id => { if (!roleById[id] || id === S.role) return; showRole(id); go(); };
  /** Goes back to the member's own holding time, also when the page came from an alert about another one. */
  const backToPlan = () => {
    if (location.search) history.replaceState(null, '', location.pathname + location.hash);
    if (index.length) setRole(plan); else showRole(plan);
  };
  on($('rungs'), 'click', e => { const v = e.target.closest('button')?.dataset.view; if (!v || v === S.view) return; S.view = v; go(); });
  const signalClick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.role) setRole(b.dataset.role);
    if ('ask' in b.dataset) b.setAttribute('aria-expanded', String(b.getAttribute('aria-expanded') !== 'true'));
    const act = b.dataset.do;
    if (act === 'own-yes' || act === 'own-no') holdings.answer(act === 'own-yes');
    else if (act === 'email') { if (alerts.state().on) tabs.open('yours'); else alerts.turnOn().then(ok => { if (!ok && !disposed) tabs.open('yours'); }); }
    else if (act === 'parts') { tabs.open('yours'); parts.open(); }
    else if (act) tabs.open(act);
  };
  on($('ladder'), 'click', signalClick);
  if (tabbed) on($('answer'), 'click', signalClick);
  const closeAsk = () => (tabbed ? $('answer') : $('ladder')).querySelector('[data-ask]')?.setAttribute('aria-expanded', 'false');
  on(document, 'pointerdown', e => { if (!e.target.closest('.verdict, .title')) closeAsk(); });
  on(document, 'keydown', e => { if (e.key === 'Escape') closeAsk(); });
  on($('ranges'), 'click', async e => { const r = e.target.closest('button')?.dataset.r; if (!r) return; S.range = r; save(); buildControls(); render(false); });
  on($('ctype'), 'change', e => { S.ctype = e.target.value; go(true); });
  on($('log'), 'click', () => { S.log = !S.log; go(true); });
  on($('draw'), 'click', () => { tabs?.open('chart'); setDrawing(!drawing); if (drawing) $('box').scrollIntoView({ block: 'nearest' }); });
  on($('tools'), 'click', () => { const open = $('toolbox').hidden; $('toolbox').hidden = !open; $('tools').setAttribute('aria-expanded', String(open)); });
  on($('presets'), 'click', e => { const p = PRESETS[e.target.closest('button')?.dataset.preset]; if (!p) return; IND.forEach(x => { x.on = p[1].includes(x.id); }); go(true); });
  on(window, 'keydown', e => { if (e.key === 'Escape' && drawing) setDrawing(false); });
  on($('ind'), 'change', e => { const x = IND.find(i => i.id === e.target.dataset.i); if (!x) return;
    if (e.target.type === 'checkbox') x.on = e.target.checked; else { const v = +e.target.value; if (!(v > 0)) return; x.p[+e.target.dataset.j] = v; }
    save(); paintPresets(); render(true); });
  on($('levels'), 'click', e => { const i = e.target.dataset.rm; if (i == null) return; levels[S.sym].splice(+i, 1); store.set('levels', levels); render(true); });
  on($('csv'), 'change', async e => { const f = e.target.files[0]; if (!f) return;
    try { const rows = parseCSV(await f.text()); if (rows.length < 30) throw new Error('Found only ' + rows.length + ' usable rows');
      const key = f.name.replace(/\.[^.]+$/, '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 16) || 'IMPORT';
      imported[key] = rows; S.sym = key; S.cmp = ''; history.replaceState(null, '', '#' + encodeURIComponent(key)); go(); $('hint').textContent = `Imported ${rows.length} rows from ${f.name}.`;
    } catch (err) { $('hint').textContent = 'Could not read that file: ' + err.message; }
    e.target.value = ''; });
  on(window, 'hashchange', () => { const h = decodeURIComponent(location.hash.slice(1)).toUpperCase(); if (h && h !== S.sym) openSym(h); });
  const mo = new MutationObserver(() => chart && render(true)); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  cleanups.push(() => mo.disconnect());
  on(matchMedia('(prefers-color-scheme: dark)'), 'change', () => chart && render(true));

  /* ---------- boot ---------- */
  booted = true;
  tabs?.start();
  (async () => {
    if (disposed) return;
    try { const r = await fetch('/api/prices/index'); if (!r.ok) throw new Error(); index = await r.json(); } catch { $('status').textContent = 'Could not load the ticker list.'; return; }
    const h = decodeURIComponent(location.hash.slice(1)).toUpperCase();
    if (h && TICKER.test(h)) S.sym = h;
    const qr = new URLSearchParams(location.search).get('role'); // links in alert emails
    if (qr && roleById[qr]) showRole(qr);
    if (new URLSearchParams(location.search).has('help') && !plans) { decide.openFor(S.sym); tabs?.open('decide'); } // links from the portfolio and price emails
    if (new URLSearchParams(location.search).has('parts')) { parts.openFor(S.sym); tabs?.open('yours'); } // links in part reminders
    if (!TICKER.test(S.sym)) S.sym = index[0].s;
    try { await load(S.sym); } catch { if (h === S.sym) $('hint').textContent = `No US stock or ETF found for ${h}.`; S.sym = index[0].s; }
    if (S.cmp && (S.cmp === S.sym || !TICKER.test(S.cmp))) S.cmp = '';
    if (disposed) return;
    buildControls(); render(); regimeRead();
  })();

  return {
    dispose() {
      disposed = true;
      cleanups.forEach(fn => fn());
      if (chart) { chart.remove(); chart = null; }
    },
    setPlan(id) { if (!roleById[id] || id === plan) return; plan = id; if (index.length) save(); backToPlan(); },
    backToPlan,
    open: openSym,
    setMarks(next) {
      if (JSON.stringify(next) === JSON.stringify(marks)) return;
      marks = next;
      planLines.forEach(l => { try { main && main.removePriceLine(l); } catch {} });
      planLines = [];
      drawMarks(holdings.get(S.sym));
    },
  };
}
