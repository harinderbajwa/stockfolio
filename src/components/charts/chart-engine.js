// Stockfolio chart workstation.
// Ported from the original single-page prototype (charting/index.html). The logic is
// kept close to the original; it renders into the markup from chart-app.tsx, looks up
// elements by data-el, loads prices from /api/prices, and cleans up on unmount.
/* eslint-disable */
import * as LC from 'lightweight-charts';
import { readChart } from '@/lib/chart-rules/engine';
import { ruleById, RULES, SOURCES } from '@/lib/chart-rules/library';
import { ROLES, roleById, TIMEFRAMES, barsFor, readFrame, readLadder, suggestRole, marketRegime } from '@/lib/chart-rules/ladder';
import { mountWatchlists } from './watchlists';
import { mountAlerts } from './alerts';

/**
 * Starts the chart inside `root` and returns a function that tears it down.
 * @param {HTMLElement} root
 * @returns {() => void}
 */
export function mountChart(root) {
  let disposed = false;
  const cleanups = [];
  const on = (target, type, fn) => { target.addEventListener(type, fn); cleanups.push(() => target.removeEventListener(type, fn)); };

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
    { id: 'sma1', name: 'SMA', p: [20], on: true,  col: '#e3a10b' },
    { id: 'sma2', name: 'SMA', p: [50], on: true,  col: '#2e6f8e' },
    { id: 'sma3', name: 'SMA', p: [200], on: true, col: '#e3120b' },
    { id: 'ema1', name: 'EMA', p: [21], on: false, col: '#8a4fbf' },
    { id: 'bb',   name: 'Bollinger', p: [20, 2], on: false, col: '#7d8a91' },
    { id: 'vol',  name: 'Volume', p: [], on: true, col: '#7d8a91' },
    { id: 'rsi',  name: 'RSI', p: [14], on: true, col: '#8a4fbf', pane: 1 },
    { id: 'macd', name: 'MACD', p: [12, 26, 9], on: true, col: '#2e6f8e', pane: 1 },
    { id: 'stoch',name: 'Stochastic', p: [14, 3], on: false, col: '#e3a10b', pane: 1 },
  ];
  const RANGES = [['3M', 63], ['6M', 126], ['1Y', 252], ['2Y', 504], ['5Y', 1260], ['All', 0]];
  const store = { get(k, d) { try { const v = localStorage.getItem('sf.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
                  set(k, v) { try { localStorage.setItem('sf.' + k, JSON.stringify(v)); } catch {} } };
  const S = Object.assign({ sym: 'AAPL', cmp: '', range: '1Y', ctype: 'candle', log: false, ind: {}, role: 'medium', view: 'setup', explain: false }, store.get('ui', {}));
  if (!roleById[S.role]) S.role = 'medium';
  if (!['bias', 'setup', 'trigger'].includes(S.view)) S.view = 'setup';
  IND.forEach(x => { const s = S.ind[x.id]; if (s) { x.on = s.on; if (s.p && s.p.length === x.p.length) x.p = s.p; } });
  let levels = store.get('levels', {});
  const names = store.get('names', {});
  const TICKER = /^[A-Z][A-Z0-9.-]{0,15}$/;
  const rememberName = (s, n) => { if (s && n && n !== s && names[s] !== n) { names[s] = n; store.set('names', names); } };
  let index = [], cache = {}, imported = {}, chart = null, main = null, drawing = false, sigCache = null;
  const icache = {}, frameCache = {};

  const wl = mountWatchlists($('wl'), $('star'), { open: s => openSym(s), esc, money: (v, s) => money(v, s), name: s => meta(s).n, store, on });
  cleanups.push(() => wl.dispose());
  const alerts = mountAlerts($('alert'), { esc, on, roleName: id => roleById[id]?.name || id });
  cleanups.push(() => alerts.dispose());
  const save = () => { S.ind = Object.fromEntries(IND.map(x => [x.id, { on: x.on, p: x.p }])); store.set('ui', S); };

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
    if (icache[key]) return icache[key];
    const r = await fetch('/api/bars/' + encodeURIComponent(sym) + '?tf=' + src);
    if (!r.ok) throw new Error('No ' + src + ' data for ' + sym);
    const rows = await r.json();
    return icache[key] = rows.map(a => ({ t: +a[0], o: +a[1], h: +a[2], l: +a[3], c: +a[4], v: +a[5] || 0 }));
  }
  /** Candles for one time frame of the ladder. */
  async function loadTf(sym, tf) {
    const bars = barsFor(tf, { [TIMEFRAMES[tf].src]: await loadSrc(sym, TIMEFRAMES[tf].src) });
    if (!bars || !bars.length) throw new Error('No data');
    return bars;
  }
  const viewTf = () => roleById[S.role][S.view];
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
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };

  /* ---------- controls ---------- */
  function buildControls() {
    if (document.activeElement !== $('sym')) $('sym').value = S.sym;
    if (document.activeElement !== $('cmp')) $('cmp').value = S.cmp;
    $('cmpx').hidden = !S.cmp;
    wl.setCurrent(S.sym, !imported[S.sym]);
    alerts.setCurrent(S.sym, S.role, !imported[S.sym]);
    $('roles').innerHTML = ROLES.map(r => `<button data-role="${r.id}" aria-pressed="${S.role === r.id}" title="${esc(r.holds)}">${esc(r.name)}</button>`).join('');
    const role = roleById[S.role];
    $('rungs').innerHTML = ['bias', 'setup', 'trigger'].map(k => `<button data-view="${k}" aria-pressed="${S.view === k}" title="${esc(k[0].toUpperCase() + k.slice(1))} chart">${k[0].toUpperCase() + k.slice(1)} · ${esc(TIMEFRAMES[role[k]].label)}</button>`).join('');
    $('ranges').innerHTML = RANGES.map(([r]) => `<button data-r="${r}" aria-pressed="${S.range === r}">${r}</button>`).join('');
    $('ctype').value = S.ctype;
    $('log').setAttribute('aria-pressed', S.log);
    $('ind').innerHTML = IND.map(x => `<label><input type="checkbox" data-i="${x.id}" ${x.on ? 'checked' : ''}><span class="sw" style="background:${x.col}"></span>${x.name}${x.p.map((p, j) => ` <input type="number" aria-label="${x.name} setting ${j+1}" data-i="${x.id}" data-j="${j}" value="${p}" min="${x.id === 'bb' && j === 1 ? 0.5 : 2}" max="400" step="${x.id === 'bb' && j === 1 ? 0.5 : 1}">`).join('')}</label>`).join('');
  }

  /* ---------- chart ---------- */
  function themeOpts() {
    const dark = isDark();
    return { dark, bg: dark ? '#10191e' : '#ffffff', ink: dark ? '#c9d3d9' : '#3b464c', grid: dark ? '#1c2a31' : '#eef3f5',
      up: dark ? '#3cc48f' : '#127a5b', down: dark ? '#ff5a4f' : '#d1100a', rule: dark ? '#27363e' : '#d3dde2' };
  }
  const line = (pane, color, extra = {}) => chart.addSeries(LC.LineSeries, { color, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, ...extra }, pane);
  const pts = (d, v) => d.map((b, i) => v[i] == null ? { time: b.t } : { time: b.t, value: v[i] });

  let series = {};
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
    $('chart').innerHTML = '';
    chart = LC.createChart($('chart'), {
      autoSize: true,
      layout: { background: { type: 'solid', color: T.bg }, textColor: T.ink, fontFamily: 'Inter, system-ui, sans-serif', fontSize: 12, panes: { separatorColor: T.rule, separatorHoverColor: T.rule, enableResize: true } },
      grid: { vertLines: { color: T.grid }, horzLines: { color: T.grid } },
      rightPriceScale: { borderVisible: false, mode: cmpData ? 2 : S.log ? 1 : 0 },
      timeScale: { borderVisible: false, rightOffset: 4, minBarSpacing: 0.5, timeVisible: TIMEFRAMES[tf].intraday === true },
      crosshair: { mode: 0 },
    });
    series = {};
    const c = data.map(b => b.c);
    const on = id => IND.find(x => x.id === id).on, P = id => IND.find(x => x.id === id).p, col = id => IND.find(x => x.id === id).col;

    // price
    if (S.ctype === 'line' || cmpData) {
      main = line(0, T.dark ? '#e9eef1' : '#121212', { lastValueVisible: true, crosshairMarkerVisible: true, title: cmpData ? S.sym : '' });
      main.setData(data.map(b => ({ time: b.t, value: b.c })));
    } else {
      main = chart.addSeries(LC.CandlestickSeries, { upColor: T.up, downColor: T.down, wickUpColor: T.up, wickDownColor: T.down, borderVisible: false, priceLineVisible: true }, 0);
      main.setData((S.ctype === 'ha' ? heikin(data) : data).map(b => ({ time: b.t, open: b.o, high: b.h, low: b.l, close: b.c })));
    }
    if (cmpData) {
      series.cmp = line(0, T.dark ? '#6fb3d4' : '#2e6f8e', { lastValueVisible: true, title: S.cmp });
      const first = data[0].t;
      series.cmp.setData(cmpData.filter(b => b.t >= first).map(b => ({ time: b.t, value: b.c })));
    }
    // overlays
    const legend = [];
    if (!cmpData) {
      ['sma1', 'sma2', 'sma3', 'ema1'].forEach(id => { if (!on(id)) return; const v = (id === 'ema1' ? ema : sma)(c, P(id)[0]); series[id] = line(0, col(id)); series[id].setData(pts(data, v)); series[id]._v = v; legend.push([id, `${IND.find(x => x.id === id).name} ${P(id)[0]}`, col(id)]); });
      if (on('bb')) { const [n, k] = P('bb'), m = sma(c, n), sd = stdev(c, n, m);
        const u = m.map((x, i) => x == null ? null : x + k*sd[i]), l = m.map((x, i) => x == null ? null : x - k*sd[i]);
        series.bbu = line(0, col('bb'), { lineStyle: 2, lineWidth: 1 }); series.bbu.setData(pts(data, u)); series.bbu._v = u;
        series.bbl = line(0, col('bb'), { lineStyle: 2, lineWidth: 1 }); series.bbl.setData(pts(data, l)); series.bbl._v = l;
        series.bbm = line(0, col('bb'), { lineWidth: 1 }); series.bbm.setData(pts(data, m));
        legend.push(['bbu', `BB ${n},${k} upper`, col('bb')], ['bbl', 'lower', col('bb')]); }
    }
    if (on('vol')) {
      series.vol = chart.addSeries(LC.HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: 'vol', lastValueVisible: false, priceLineVisible: false }, 0);
      series.vol.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      const a = T.dark ? '55' : '44';
      series.vol.setData(data.map((b, i) => ({ time: b.t, value: b.v, color: (b.c >= (i ? data[i-1].c : b.o) ? T.up : T.down) + a })));
    }
    // lower panes
    let pane = 0;
    if (on('rsi')) { pane++; const v = rsi(c, P('rsi')[0]); series.rsi = line(pane, col('rsi'), { lastValueVisible: true, priceFormat: { type: 'custom', formatter: x => x.toFixed(0) } }); series.rsi.setData(pts(data, v)); series.rsi._v = v;
      [70, 30].forEach(p => series.rsi.createPriceLine({ price: p, color: T.ink, lineWidth: 1, lineStyle: 2, axisLabelVisible: false }));
      series.rsi.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) }); }
    if (on('macd')) { pane++; const [f, s, g] = P('macd'), r = macd(c, f, s, g);
      series.mh = chart.addSeries(LC.HistogramSeries, { priceLineVisible: false, lastValueVisible: false, priceFormat: { type: 'custom', formatter: x => x.toFixed(2) } }, pane);
      series.mh.setData(data.map((b, i) => r.h[i] == null ? { time: b.t } : { time: b.t, value: r.h[i], color: (r.h[i] >= 0 ? T.up : T.down) + '99' }));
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
    if (!cmpData && tf === '1d' && on('sma2') && on('sma3')) LC.createSeriesMarkers(main, sig.crosses.slice(-8).map(x => ({ time: x.t, position: x.up ? 'belowBar' : 'aboveBar', color: x.up ? T.up : T.down, shape: x.up ? 'arrowUp' : 'arrowDown', text: x.up ? 'Golden cross' : 'Death cross' })));
    // levels
    if (!cmpData) (levels[S.sym] || []).forEach(p => main.createPriceLine({ price: p, color: T.dark ? '#6fb3d4' : '#2e6f8e', lineWidth: 1, lineStyle: 0, axisLabelVisible: true, title: 'level' }));

    // range
    if (oldRange) chart.timeScale().setVisibleLogicalRange(oldRange); else applyRange(data, tf);

    // legend
    const showLegend = i => {
      i = Math.max(0, Math.min(data.length - 1, i ?? data.length - 1));
      const b = data[i], prev = data[i-1], ch = prev ? b.c / prev.c - 1 : 0;
      let h = `<i><b>${esc(S.sym)}</b> <span class="k">${esc(TIMEFRAMES[tf].short)} · ${esc(longDate(b.t))}</span></i>`;
      if (!cmpData) h += `<i><span class="k">O</span> ${num2(b.o)} <span class="k">H</span> ${num2(b.h)} <span class="k">L</span> ${num2(b.l)} <span class="k">C</span> ${num2(b.c)} <span class="${ch >= 0 ? 'pos' : 'neg'}">${pct(ch)}</span></i>`;
      if (b.v) h += `<i><span class="k">Vol</span> ${vol(b.v)}</i>`;
      h += '<br>' + legend.map(([id, lab, cl]) => `<i style="color:${cl}">${esc(lab)} ${num2(series[id]._v[i])}</i>`).join('');
      if (series.rsi) h += `<i style="color:${col('rsi')}">RSI ${num2(series.rsi._v[i])}</i>`;
      if (series.mm) h += `<i style="color:${col('macd')}">MACD ${num2(series.mm._v[i])} / ${num2(series.ms._v[i])}</i>`;
      if (series.sk) h += `<i style="color:${col('stoch')}">%K ${num2(series.sk._v[i])}</i>`;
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
    chartRead(daily, S.sym);
    ladderRead(S.sym);
  }
  // ranges are in trading days; other time frames convert them to their own candle counts
  const PER_DAY = { '5m': 78, '15m': 26, '1h': 7, '4h': 2, '1d': 1, '1w': 1 / 5, '1mo': 1 / 21 };
  function applyRange(data, tf = viewTf()) {
    const n = Math.round((RANGES.find(r => r[0] === S.range) || [0, 252])[1] * (PER_DAY[tf] || 1));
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
  function summary(d, g) {
    const s = S.sym, last = d[d.length - 1], ch = g.c / g.prev - 1, name = meta(s).n;
    const a50 = g.s50 != null && g.c > g.s50, a200 = g.s200 != null && g.c > g.s200;
    let trend;
    if (g.s200 == null) trend = a50 ? 'trading above its 50-day average' : 'trading below its 50-day average';
    else if (a50 && a200) trend = 'in an uptrend, above its 50- and 200-day averages';
    else if (!a50 && !a200) trend = 'in a downtrend, below its 50- and 200-day averages';
    else if (a200) trend = 'pulling back inside a longer uptrend';
    else trend = 'bouncing inside a longer downtrend';
    $('headline').textContent = `${s} is ${trend}`;
    $('subline').textContent = `${name} · daily candles through ${longDate(last.t)}`;
    const figs = [
      [money(g.c, s), `Close <span class="${ch >= 0 ? 'pos' : 'neg'}">${pct(ch)}</span>`],
      [g.s200 ? pct(g.c / g.s200 - 1) : '–', 'vs 200-day average'],
      [g.rsi != null ? g.rsi.toFixed(0) : '–', 'RSI (14)'],
      [g.atr != null ? (g.atr / g.c * 100).toFixed(1) + '%' : '–', 'Daily range (ATR 14)'],
      [pct(g.c / g.hi - 1), `From 52-week high ${esc(money(g.hi, s))}`],
    ];
    $('figs').innerHTML = figs.map(([b, l]) => `<div class="fig"><b>${esc(b)}</b><span>${l}</span></div>`).join('');

    const L = [];
    const lastX = g.crosses[g.crosses.length - 1];
    if (lastX) L.push([lastX.up ? 'Golden cross in force' : 'Death cross in force', `50-day crossed ${lastX.up ? 'above' : 'below'} the 200-day on ${longDate(lastX.t)}.`]);
    else if (g.s200 != null) L.push([g.s50 > g.s200 ? '50-day above 200-day' : '50-day below 200-day', 'No crossover in the loaded history.']);
    if (g.rsi != null) L.push(g.rsi >= 70 ? ['Overbought', `RSI ${g.rsi.toFixed(0)} is above 70.`] : g.rsi <= 30 ? ['Oversold', `RSI ${g.rsi.toFixed(0)} is below 30.`] : ['Momentum neutral', `RSI ${g.rsi.toFixed(0)}, between 30 and 70.`]);
    const lastM = g.mx[g.mx.length - 1];
    if (lastM) { const ago = d.length - 1 - d.findIndex(b => b.t === lastM.t); L.push([`MACD ${lastM.up ? 'bullish' : 'bearish'}`, `Crossed ${lastM.up ? 'above' : 'below'} its signal line ${ago === 0 ? 'today' : ago + ' session' + (ago > 1 ? 's' : '') + ' ago'} (${longDate(lastM.t)}).`]); }
    if (g.squeeze) L.push(['Bollinger squeeze', 'Band width is at a six-month low; a larger move often follows.']);
    else if (g.pctB != null && (g.pctB > 1 || g.pctB < 0)) L.push([g.pctB > 1 ? 'Above upper band' : 'Below lower band', 'Price closed outside the 20-day Bollinger Band.']);
    if (g.c >= g.hi * 0.98) L.push(['Near 52-week high', `Within 2% of ${money(g.hi, s)}.`]);
    if (g.c <= g.lo * 1.02) L.push(['Near 52-week low', `Within 2% of ${money(g.lo, s)}.`]);
    $('sig').innerHTML = L.map(([t, x]) => `<li><span class="t">${esc(t)}</span><br><span class="d">${esc(x)}</span></li>`).join('');

    // returns
    const back = n => d.length > n ? g.c / d[d.length - 1 - n].c - 1 : null;
    const y0 = d.findLast(b => b.t < last.t.slice(0, 4) + '-01-01');
    const R = [['1W', back(5)], ['1M', back(21)], ['3M', back(63)], ['YTD', y0 ? g.c / y0.c - 1 : null], ['1Y', back(252)], ['3Y', back(756)]].filter(r => r[1] != null);
    const mxv = Math.max(...R.map(r => Math.abs(r[1])), 0.01);
    $('rets').innerHTML = R.map(([k, v]) => { const w = Math.abs(v) / mxv * 50; return `<div class="r"><span>${k}</span><span class="track"><span class="fill" style="${v >= 0 ? 'left:50%' : `left:${50 - w}%`};width:${w}%;background:var(${v >= 0 ? '--up' : '--down'})"></span></span><span class="v ${v >= 0 ? 'pos' : 'neg'}">${pct(v)}</span></div>`; }).join('');

    // levels
    const lv = levels[s] || [];
    $('levels').innerHTML = lv.length ? lv.map((p, i) => `<li><span>${esc(money(p, s))} <span class="d" style="color:var(--mute);font-size:13px">${pct(p / g.c - 1)} from close</span></span><button data-rm="${i}" aria-label="Remove level">Remove</button></li>`).join('')
      : '<li><p class="empty">Press “Add level”, then click the price chart to mark support or resistance.</p></li>';
  }

  /* ---------- chart read (rules library) ---------- */
  async function chartRead(d, s) {
    const box = $('read'); if (!box) return;
    const MKT = 'SPY';
    let market = null;
    if (s !== MKT && index.some(x => x.s === MKT)) { try { market = await load(MKT); } catch {} }
    if (disposed || s !== S.sym) return;
    const r = readChart(d, { fmt: v => money(v, s), market, marketName: MKT });
    const videos = Object.values(SOURCES).filter(v => !v.duplicateOf).length;
    if (!r.findings.length) { box.innerHTML = `<p class="empty">${esc(r.stance)}.</p>`; return; }
    const w = f => (ruleById[f.rule]?.weight || 1) * Math.abs(f.dir);
    const ev = r.findings.filter(f => f.dir).sort((a, b) => w(b) - w(a));
    const ctx = r.findings.filter(f => !f.dir);
    const item = f => `<li class="${f.dir > 0 ? 'bull' : f.dir < 0 ? 'bear' : 'ctx'}"><span class="mk" aria-hidden="true">${f.dir > 0 ? '▲' : f.dir < 0 ? '▼' : '•'}</span><span><span class="t">${esc(f.title)}</span><br><span class="d">${esc(f.detail)}</span><br><span class="rn">${esc(ruleById[f.rule]?.name || f.rule)}</span></span></li>`;
    const bulls = ev.filter(f => f.dir > 0).length, bears = ev.length - bulls;
    box.innerHTML = `<p class="stance ${r.bias > 0 ? 'up' : r.bias < 0 ? 'down' : ''}"><b>${esc(r.stance)}</b> <span class="d">${bulls} bullish and ${bears} bearish pieces of evidence, weighted score ${r.score > 0 ? '+' : ''}${r.score}</span></p>`
      + `<ul class="sig rd">${ev.map(item).join('')}</ul>`
      + (ctx.length ? `<details><summary>Levels and plan (${ctx.length})</summary><ul class="sig rd">${ctx.map(item).join('')}</ul></details>` : '')
      + `<p class="d note">Technical read from ${RULES.length} rules learned from ${videos} charting lessons, on daily closes. Not a buy or sell recommendation; news, earnings and analyst views are not in it yet.</p>`;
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
    return frameCache[sym] = { fr, sg: src['1d'] ? suggestRole(fr, src['1d']) : null };
  }
  async function ladderRead(sym) {
    const box = $('ladder'); if (!box) return;
    if (!frameCache[sym]) box.innerHTML = '<p class="empty">Reading the time frames…</p>';
    const { fr, sg } = await frames(sym);
    if (disposed || sym !== S.sym) return;
    const role = roleById[S.role], f = v => money(v, sym);
    const L = readLadder({ bias: fr[role.bias], setup: fr[role.setup], trigger: fr[role.trigger] }, role, { fmt: f });
    const cls = L.state === 'signal' ? (L.side > 0 ? 'up' : 'down') : '';
    const showPlan = L.plan && ['signal', 'poor-rr', 'wait-trigger'].includes(L.state);
    const rung = k => { const x = fr[role[k]], lab = TIMEFRAMES[role[k]].label;
      if (!x?.ok) return `<li><span class="k">${k[0].toUpperCase() + k.slice(1)}</span><span>${esc(lab)}</span><span class="d">${esc(x?.reason || 'no data')}</span></li>`;
      const t = { up: '▲ uptrend', down: '▼ downtrend', range: '• range' }[x.trend];
      return `<li><span class="k">${k[0].toUpperCase() + k.slice(1)}</span><span>${esc(lab)}</span><span class="${x.trend === 'up' ? 'pos' : x.trend === 'down' ? 'neg' : 'd'}">${t}</span>${x.clarity != null ? `<span class="d">${Math.round(x.clarity * 100)}% of breaks held</span>` : ''}</li>`; };
    let h = `<p class="stance ${cls}"><b>${esc(L.title)}</b> <span class="d">${esc(role.name)} · ${esc(role.holds)}</span></p>`
      + `<p class="sum">${esc(L.summary)}</p>`;
    if (showPlan) {
      const p = L.plan;
      h += `<dl class="plan"><div><dt>${L.state === 'signal' ? 'Entry' : 'Price now'}</dt><dd>${esc(f(p.entry))}</dd></div>`
        + `<div><dt>Invalidation</dt><dd>${esc(f(p.invalidation))} <span class="d">${(p.riskPct * 100).toFixed(1)}%</span></dd></div>`
        + `<div><dt>Target${p.targets.length > 1 ? 's' : ''}</dt><dd>${p.targets.length ? p.targets.map(x => esc(f(x))).join(', ') : '–'}</dd></div>`
        + `<div><dt>Reward to risk</dt><dd>${p.rr != null ? p.rr.toFixed(1) + ' to 1' : '–'}</dd></div></dl>`;
    }
    h += `<ul class="rungs">${['bias', 'setup', 'trigger'].map(rung).join('')}</ul>`;
    h += `<button type="button" class="explain" data-explain aria-pressed="${S.explain}">${S.explain ? 'Hide explanation' : 'Explain'}</button>`;
    if (S.explain) {
      h += `<ul class="sig rd why">${L.why.map(w => `<li class="${w.ok === true ? 'bull' : w.ok === false ? 'bear' : 'ctx'}"><span class="mk" aria-hidden="true">${w.ok === true ? '✓' : w.ok === false ? '✗' : '•'}</span><span><span class="d">${esc(w.text)}</span><br><span class="rn">${esc(ruleById[w.rule]?.name || w.rule)}${RULE_SRC(w.rule) ? ' · ' + esc(RULE_SRC(w.rule)) : ''}</span></span></li>`).join('')}</ul>`;
      const lv = fr[role.bias]?.ok ? fr[role.bias].levels.slice(0, 4) : [];
      if (lv.length) h += `<p class="d"><b>Strongest ${esc(TIMEFRAMES[role.bias].label.toLowerCase())} levels</b> (of 5: turning point, rejections, both roles, sharp move, recent): ${lv.map(l => `${esc(f(l.price))} (${l.score})`).join(', ')}.</p>`;
    }
    if (sg?.best) {
      const b = sg.best;
      h += `<p class="suggest d">Suits <b>${esc(b.role.name.toLowerCase())}</b> best: ${esc(b.reasons.join(', '))}; moves ${(sg.atrPct * 100).toFixed(1)}% a day.${b.role.id !== S.role ? ` <button type="button" data-role="${b.role.id}">Switch</button>` : ''}</p>`;
    }
    h += `<p class="d note">Signals use closed candles only and are technical, not investment advice. Earnings, news and analyst views are not in them yet.</p>`;
    box.innerHTML = h;
    // draw the plan on the chart
    planLines.forEach(l => { try { main && main.removePriceLine(l); } catch {} });
    planLines = [];
    if (showPlan && main && !S.cmp) {
      const T = themeOpts(), p = L.plan;
      planLines.push(main.createPriceLine({ price: p.invalidation, color: T.down, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: 'invalidation' }));
      p.targets.slice(0, 2).forEach((x, i) => planLines.push(main.createPriceLine({ price: x, color: T.up, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: 'target ' + (i + 1) })));
    }
  }
  async function regimeRead() {
    const el = $('regime'); if (!el) return;
    let qqq = null, spy = null;
    try { if (index.some(x => x.s === 'QQQ')) qqq = await load('QQQ'); } catch {}
    try { if (index.some(x => x.s === 'SPY')) spy = await load('SPY'); } catch {}
    if (disposed) return;
    const r = marketRegime(qqq, spy), parts = [];
    if (r.timing) parts.push(`Nasdaq (QQQ) ${r.timing.side > 0 ? 'above' : 'below'} its 21-day EMA for ${r.timing.run} close${r.timing.run > 1 ? 's' : ''}: timing ${r.timing.on ? 'buy signal on' : r.timing.off ? 'signal off' : 'undecided'}`);
    if (r.trend) parts.push(`S&P 500 (SPY) ${r.trend.above ? 'above' : 'below'} its 200-day average`);
    el.className = 'regime ' + (r.tone > 0 ? 'up' : r.tone < 0 ? 'down' : '');
    el.textContent = parts.length ? 'Market: ' + parts.join('; ') + '.' : '';
  }

  /* ---------- events ---------- */
  function setDrawing(v) { drawing = v; $('draw').setAttribute('aria-pressed', v); $('box').classList.toggle('drawing', v); $('hint').textContent = v ? 'Click the price chart where you want the level. Press Esc to cancel.' : ''; }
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
    S.sym = sym; if (S.cmp === S.sym) S.cmp = '';
    if (location.hash.slice(1) !== sym) history.replaceState(null, '', '#' + encodeURIComponent(sym));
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
  const setRole = id => { if (!roleById[id] || id === S.role) return; S.role = id; go(); };
  on($('roles'), 'click', e => { const r = e.target.closest('button')?.dataset.role; if (r) setRole(r); });
  on($('rungs'), 'click', e => { const v = e.target.closest('button')?.dataset.view; if (!v || v === S.view) return; S.view = v; go(); });
  on($('ladder'), 'click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.role) setRole(b.dataset.role);
    else if (b.hasAttribute('data-explain')) { S.explain = !S.explain; save(); ladderRead(S.sym); }
  });
  on($('ranges'), 'click', async e => { const r = e.target.closest('button')?.dataset.r; if (!r) return; S.range = r; save(); buildControls(); render(false); });
  on($('ctype'), 'change', e => { S.ctype = e.target.value; go(true); });
  on($('log'), 'click', () => { S.log = !S.log; go(true); });
  on($('draw'), 'click', () => setDrawing(!drawing));
  on(window, 'keydown', e => { if (e.key === 'Escape' && drawing) setDrawing(false); });
  on($('ind'), 'change', e => { const x = IND.find(i => i.id === e.target.dataset.i); if (!x) return;
    if (e.target.type === 'checkbox') x.on = e.target.checked; else { const v = +e.target.value; if (!(v > 0)) return; x.p[+e.target.dataset.j] = v; }
    save(); render(true); });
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
  (async () => {
    if (disposed) return;
    try { const r = await fetch('/api/prices/index'); if (!r.ok) throw new Error(); index = await r.json(); } catch { $('status').textContent = 'Could not load the ticker list.'; return; }
    const h = decodeURIComponent(location.hash.slice(1)).toUpperCase();
    if (h && TICKER.test(h)) S.sym = h;
    const qr = new URLSearchParams(location.search).get('role'); // links in alert emails
    if (qr && roleById[qr]) { S.role = qr; save(); }
    if (!TICKER.test(S.sym)) S.sym = index[0].s;
    try { await load(S.sym); } catch { if (h === S.sym) $('hint').textContent = `No US stock or ETF found for ${h}.`; S.sym = index[0].s; }
    if (S.cmp && (S.cmp === S.sym || !TICKER.test(S.cmp))) S.cmp = '';
    if (disposed) return;
    buildControls(); render(); regimeRead();
  })();

  return () => {
    disposed = true;
    cleanups.forEach(fn => fn());
    if (chart) { chart.remove(); chart = null; }
  };
}
