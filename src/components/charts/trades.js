// The member's own trades in the open stock, uploaded from Robinhood on the account page:
// a dated list under the chart, and a mark on the chart for each day they bought or sold.
import { createClient } from '@/lib/supabase/client';
import { shareWords } from '@/lib/chart-rules/position';

const WORDS = { buy: 'Bought', sell: 'Sold', split: 'Split or exchange', in: 'Received', out: 'Moved out', other: 'Other change' };
const SHORT = 6;

/**
 * @param {HTMLElement} box
 * @param {{ esc: (s: any) => string, on: Function, onChange: () => void }} ctx onChange runs when the open stock's trades arrive
 */
export function mountTrades(box, { esc, on, onChange }) {
  const db = createClient();
  const cache = {}; // symbol -> trades, newest first
  let sym = '', real = true, all = false, disposed = false;
  const list = () => (real && cache[sym]) || [];
  const price = v => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(v);
  const month = d => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  const day = d => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

  async function load(s) {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from('imported_trades').select('traded_on, kind, shares, price, account, auto')
        .eq('symbol', s).order('traded_on', { ascending: false }).order('id').range(from, from + 999);
      if (disposed) return;
      if (error) { delete cache[s]; return; } // not set up, or offline: the card stays hidden
      rows.push(...data);
      if (data.length < 1000) break;
    }
    cache[s] = rows.map(r => ({ d: r.traded_on, kind: r.kind, shares: +r.shares, price: r.price == null ? null : +r.price, account: r.account, auto: r.auto }));
    if (s === sym) { paint(); onChange(); }
  }

  /** Automatic buys, often one every day, become one line for each month and account. */
  function lines(rows) {
    const out = [], months = new Map();
    for (const r of rows) {
      if (!r.auto || r.kind !== 'buy') { out.push(r); continue; }
      const key = r.d.slice(0, 7) + r.account, m = months.get(key);
      if (!m) { const x = { ...r, n: 1, cost: (r.price || 0) * r.shares }; months.set(key, x); out.push(x); }
      else { m.n++; m.shares += r.shares; m.cost += (r.price || 0) * r.shares; }
    }
    for (const m of months.values()) if (m.n > 1) { m.price = m.cost / m.shares || null; m.month = true; }
    return out;
  }

  function paint() {
    const rows = lines(list());
    box.hidden = !rows.length;
    if (!rows.length) { box.innerHTML = ''; return; }
    const accounts = new Set(rows.map(r => r.account)).size > 1;
    const what = r => r.kind === 'split' ? `${r.shares > 0 ? '+' : '−'}${shareWords(Math.abs(r.shares))}`
      : shareWords(Math.abs(r.shares)) + (r.price ? ` at ${price(r.price)}${r.month ? ' on average' : ''}` : '');
    box.innerHTML = `<h2>Your trades in ${esc(sym)}</h2><ul>${rows.slice(0, all ? undefined : SHORT).map(r =>
      `<li><span><b class="${r.kind === 'buy' ? 'pos' : r.kind === 'sell' ? 'neg' : ''}">${WORDS[r.kind] || WORDS.other}</b> ${esc(what(r))}</span><span class="d">${esc(r.month ? `${month(r.d)}, ${r.n} automatic buys` : day(r.d) + (r.auto ? ', automatic' : ''))}${accounts ? ' · ' + esc(r.account) : ''}</span></li>`).join('')}</ul>`
      + (rows.length > SHORT ? `<button type="button" data-all aria-expanded="${all}">${all ? 'Show fewer' : `Show all ${rows.length}`}</button>` : '')
      + `<p class="d">${rows.some(r => r.kind === 'split') ? 'Prices are what you paid at the time, before any later split. ' : ''}From your Robinhood report. <a href="/account#robinhood">Upload a newer one</a></p>`;
  }
  on(box, 'click', e => { if (e.target.closest('[data-all]')) { all = !all; paint(); box.querySelector('[data-all]')?.focus({ preventScroll: true }); } });

  return {
    setCurrent(s, isReal = true) {
      if (s === sym && isReal === real) return;
      sym = s; real = isReal; all = false; paint();
      if (s && real && !cache[s]) { cache[s] = []; load(s); }
    },
    /** One mark per candle and side, with the shares in words except for automatic buys, which can be daily. Only for daily and longer candles: the report has no times of day. */
    markers(data) {
      if (!data.length || typeof data[0].t !== 'string') return [];
      const sums = new Map();
      for (const r of list()) {
        if (r.kind !== 'buy' && r.kind !== 'sell' || r.d < data[0].t) continue;
        let lo = 0, hi = data.length - 1; // the last candle that starts on or before that day
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (data[mid].t <= r.d) lo = mid; else hi = mid - 1; }
        const key = lo + r.kind + r.auto;
        sums.set(key, { i: lo, t: data[lo].t, auto: r.auto, buy: r.kind === 'buy', n: (sums.get(key)?.n || 0) + Math.abs(r.shares) });
      }
      return [...sums.values()].sort((a, b) => a.i - b.i)
        .map(m => ({ ...m, text: m.auto ? '' : `${m.buy ? 'Bought' : 'Sold'} ${m.n.toLocaleString('en-US', { maximumFractionDigits: 2 })}` }));
    },
    dispose() { disposed = true; },
  };
}
