// The "Do you own this stock?" question on the Trade signal card. Answering is optional:
// without an answer the card shows the general signal. Answers live in public.holdings,
// limited to their owner by RLS, and the alert emails use them too.
// Stocks in a connected brokerage account (public.imported_positions) are filled in from there,
// and only what the account does not know is asked.
import { createClient } from '@/lib/supabase/client';
import { mergePosition, shareWords } from '@/lib/chart-rules/position';

/** The table, or one of its columns, is not there: the migration has not been run. */
const NO_TABLE = ['42P01', 'PGRST205', '42703', 'PGRST204'];
/** The optional amounts: [field, question for owners, question for others, sign, example, limit]. */
const FIELDS = [
  ['paid', 'Price you paid per share', null, '$', '182.50', 1e7],
  ['shares', 'How many shares you own', null, '', '10', 1e9],
  ['budget', 'How much more you would invest', 'How much you would invest', '$', '2,000', 1e12],
];

/**
 * @param {HTMLElement} box
 * @param {{ esc: (s: any) => string, on: Function, onChange: () => void, onReady: () => void, plain?: boolean }} ctx plain: leave out what only advice needs; onChange runs when the open stock's answer changes, onReady once the saved answers are in
 */
export function mountHoldings(box, ctx) {
  const { esc, on, onChange } = ctx;
  const db = createClient();
  const rows = {}; // what they typed: symbol -> { owns, paid, shares, budget }
  let fromBroker = {}; // what their brokerage accounts say: symbol -> { shares, paid, estimated, brokers }
  const quotes = {}; // symbol -> { price, fund }, for the stocks they own shares of
  let asked = '';
  const num = v => v == null ? null : +v;
  const price = v => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(v);
  let ready = false, session = false, busy = false, msg = '', disposed = false;
  let sym = '', saved = true, at = null; // at: the control to give focus back to after a save

  async function load() {
    const { data, error } = await db.from('holdings').select('symbol, owns, paid, shares, budget').limit(1000);
    if (disposed) return;
    if (error) { session = true; if (!NO_TABLE.includes(error.code)) msg = 'Could not load your saved answers. Reload the page to try again.'; }
    else for (const r of data) rows[r.symbol] = { owns: r.owns, paid: num(r.paid), shares: num(r.shares), budget: num(r.budget) };
    await loadBroker();
    if (disposed) return;
    ready = true;
    paint();
    if (pos(sym)) onChange(); else ctx.onReady();
    priceAll();
    // Bring connections up to date if they are due, then show what changed.
    const r = await fetch('/api/connections/sync', { method: 'POST' }).then(x => x.ok ? x.json() : null).catch(() => null);
    if (!r?.updated || disposed) return;
    await loadBroker();
    if (disposed) return;
    if (!box.contains(document.activeElement)) paint(); // do not wipe what they are typing
    onChange(); asked = ''; priceAll();
  }
  async function loadBroker() {
    const { data, error } = await db.from('imported_positions').select('*').limit(1000); // newer columns are missing until their migration is run
    if (!error) fromBroker = Object.fromEntries(data.map(r => [r.symbol, { shares: +r.shares, paid: num(r.paid), estimated: !!r.estimated, brokers: r.brokers ?? ['Robinhood'] }]));
  }
  /** An imported CSV chart is not the real stock, so the account has nothing to say about it. */
  const imported = s => s === sym && !saved ? null : fromBroker[s];
  const pos = s => mergePosition(rows[s], imported(s));

  const held = () => saved ? [...new Set([...Object.keys(rows), ...Object.keys(fromBroker)])].filter(s => pos(s).shares) : [];
  /** Gets prices for every stock with a share count, so weight() can compare them. */
  async function priceAll() {
    const list = held().sort(), key = list.join();
    if (list.length < 2 || key === asked) return;
    asked = key;
    try {
      for (let i = 0; i < list.length; i += 100) {
        const r = await fetch('/api/quotes?s=' + list.slice(i, i + 100).map(encodeURIComponent).join(','));
        if (!r.ok) throw new Error();
        for (const q of await r.json()) quotes[q.s] = q;
      }
    } catch { if (asked === key) asked = ''; return; }
    if (!disposed) onChange();
  }

  /** Saves the answer for the open stock; null takes it back. */
  async function put(next) {
    const s = sym;
    msg = '';
    if (saved && !session) {
      busy = true; paint();
      const { error } = next ? await db.from('holdings').upsert({ symbol: s, ...next }, { onConflict: 'user_id,symbol' })
        : await db.from('holdings').delete().eq('symbol', s);
      if (disposed) return;
      busy = false;
      if (error) { if (s === sym) msg = 'Could not save that. Try again.'; paint(); return; }
    }
    if (next) rows[s] = next; else delete rows[s];
    paint();
    if (s === sym) onChange();
    priceAll();
  }

  function paint() {
    if (!ready || !sym) { box.innerHTML = ''; return; }
    if (box.contains(document.activeElement)) at = document.activeElement.dataset.a;
    const a = pos(sym), rh = imported(sym), dis = busy ? 'disabled' : '';
    const known = rh ? `<div class="q"><span>You own ${esc(sym)}</span></div><p class="d">From ${esc(rh.brokers.join(' and '))}: ${esc(shareWords(rh.shares))}${rh.paid ? `, bought at ${esc(price(rh.paid))} on average` : ''}. <a href="/account#${rh.brokers[0].toLowerCase()}">Settings</a></p>`
      + (rh.paid && rh.estimated ? '<p class="d">The average is an estimate, because you sold some. <a href="/account#averages">Enter the one Robinhood shows</a></p>' : '') : '';
    let h = known || `<div class="q"><span id="sf-own">Do you own ${esc(sym)}?</span><div class="seg" role="group" aria-labelledby="sf-own">`
      + `<button type="button" data-a="no" aria-pressed="${a?.owns === false}" ${dis}>No</button><button type="button" data-a="yes" aria-pressed="${a?.owns === true}" ${dis}>Yes</button></div></div>`;
    if (!a) h += `<p class="d">Optional. ${ctx.plain ? 'It shows your gain or loss here.' : 'Your answer makes the advice fit you.'}</p>`;
    const fields = a ? FIELDS.filter(f => (a.owns || f[2]) && !(ctx.plain && (!a.owns || f[0] === 'budget')) && !(rh && (f[0] === 'shares' || f[0] === 'paid' && rh.paid))) : [];
    if (a && (!ctx.plain || fields.length)) h += '<form novalidate><p class="d">All optional.</p>' + fields.map(([k, own, other, sign, eg]) =>
      `<div class="f"><label for="sf-${k}">${a.owns ? own : other}</label><span class="amt"><span aria-hidden="true">${sign}</span>`
      + `<input id="sf-${k}" data-a="${k}" type="text" inputmode="decimal" autocomplete="off" placeholder="${eg}" value="${a[k] == null ? '' : a[k].toLocaleString('en-US', { maximumFractionDigits: 6 })}" ${dis}></span></div>`).join('')
      + `<p class="act"><button type="submit" data-a="save" ${dis}>Save</button>${rh ? '' : `<button type="button" class="quiet" data-a="clear" ${dis}>Clear my answer</button>`}</p></form>`;
    if (a && (session || !saved)) h += `<p class="d">${saved ? 'Kept until you close this page. To save it, the holdings migration must be run in Supabase.' : 'Kept until you close this page, like the imported file.'}</p>`;
    if (msg) h += `<p class="wlmsg" role="alert">${esc(msg)}</p>`;
    box.innerHTML = h;
    if (at && !busy) { box.querySelector(`[data-a="${at}"]`)?.focus({ preventScroll: true }); at = null; }
  }

  const answer = owns => { if (rows[sym]?.owns !== owns) put({ owns, paid: null, shares: null, budget: null }); };
  on(box, 'click', e => {
    const k = e.target.closest('button')?.dataset.a; if (!k || busy) return;
    if (k === 'no' || k === 'yes') answer(k === 'yes');
    else if (k === 'clear') put(null);
  });
  on(box, 'submit', e => {
    e.preventDefault(); if (busy) return;
    const next = rows[sym] ? { ...rows[sym] } : { owns: true, paid: null, shares: null, budget: null };
    for (const [k, , , , eg, limit] of FIELDS) {
      const input = box.querySelector(`input[data-a="${k}"]`); if (!input) continue;
      const text = input.value.replace(/[$,\s]/g, ''), v = text === '' ? null : +text;
      if (v != null && !(v > 0 && v < limit)) {
        box.querySelector('.wlmsg')?.remove();
        box.insertAdjacentHTML('beforeend', `<p class="wlmsg" role="alert">Enter a number above zero, such as ${eg}.</p>`);
        input.focus();
        return;
      }
      next[k] = v;
    }
    if (next.paid != null) next.owns = true; // asked for a stock the account holds, whatever they typed before
    put(next);
  });

  load();
  return {
    /** @returns {import('@/lib/chart-rules/position').Position | null} */
    get: pos,
    ready: () => ready,
    /** Answers "Do you own this stock?" for the open one. */
    answer(owns) { if (ready && !busy) answer(owns); },
    /** Every stock they said they own or that their account holds. */
    owned: () => [...new Set([...Object.keys(rows), ...Object.keys(fromBroker)])].filter(s => pos(s)?.owns).sort(),
    /** The open stock's part of all the stocks they entered, or null when there is nothing to compare. */
    weight(s) {
      const list = held();
      if (list.length < 2 || !pos(s)?.shares || list.some(x => !quotes[x])) return null;
      const worth = x => pos(x).shares * quotes[x].price;
      return { share: worth(s) / list.reduce((t, x) => t + worth(x), 0), fund: quotes[s].fund };
    },
    setCurrent(s, canSave = true) { if (s === sym && canSave === saved) return; sym = s; saved = canSave; msg = ''; paint(); },
    dispose() { disposed = true; },
  };
}
