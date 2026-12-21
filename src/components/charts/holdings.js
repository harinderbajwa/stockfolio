// The "Do you own this stock?" question on the Trade signal card. Answering is optional:
// without an answer the card shows the general signal. Answers live in public.holdings,
// limited to their owner by RLS, and the alert emails use them too.
import { createClient } from '@/lib/supabase/client';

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
 * @param {{ esc: (s: any) => string, on: Function, onChange: () => void }} ctx onChange runs when the open stock's answer changes
 */
export function mountHoldings(box, ctx) {
  const { esc, on, onChange } = ctx;
  const db = createClient();
  const rows = {}; // symbol -> { owns, paid, shares, budget }
  const quotes = {}; // symbol -> { price, fund }, for the stocks they own shares of
  let asked = '';
  const num = v => v == null ? null : +v;
  let ready = false, session = false, busy = false, msg = '', disposed = false;
  let sym = '', saved = true, at = null; // at: the control to give focus back to after a save

  async function load() {
    const { data, error } = await db.from('holdings').select('symbol, owns, paid, shares, budget').limit(1000);
    if (disposed) return;
    ready = true;
    if (error) { session = true; if (!NO_TABLE.includes(error.code)) msg = 'Could not load your saved answers. Reload the page to try again.'; }
    else for (const r of data) rows[r.symbol] = { owns: r.owns, paid: num(r.paid), shares: num(r.shares), budget: num(r.budget) };
    paint();
    if (rows[sym]) onChange();
    priceAll();
  }

  const held = () => saved ? Object.keys(rows).filter(s => rows[s].shares) : [];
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
    const a = rows[sym], dis = busy ? 'disabled' : '';
    let h = `<div class="q"><span id="sf-own">Do you own ${esc(sym)}?</span><div class="seg" role="group" aria-labelledby="sf-own">`
      + `<button type="button" data-a="no" aria-pressed="${a?.owns === false}" ${dis}>No</button><button type="button" data-a="yes" aria-pressed="${a?.owns === true}" ${dis}>Yes</button></div></div>`;
    if (!a) h += '<p class="d">Optional. Your answer makes the advice fit you.</p>';
    if (a) h += '<form novalidate><p class="d">All optional.</p>' + FIELDS.filter(f => a.owns || f[2]).map(([k, own, other, sign, eg]) =>
      `<div class="f"><label for="sf-${k}">${a.owns ? own : other}</label><span class="amt"><span aria-hidden="true">${sign}</span>`
      + `<input id="sf-${k}" data-a="${k}" type="text" inputmode="decimal" autocomplete="off" placeholder="${eg}" value="${a[k] == null ? '' : a[k].toLocaleString('en-US', { maximumFractionDigits: 6 })}" ${dis}></span></div>`).join('')
      + `<p class="act"><button type="submit" data-a="save" ${dis}>Save</button><button type="button" class="quiet" data-a="clear" ${dis}>Clear my answer</button></p></form>`;
    if (a && (session || !saved)) h += `<p class="d">${saved ? 'Kept until you close this page. To save it, the holdings migration must be run in Supabase.' : 'Kept until you close this page, like the imported file.'}</p>`;
    if (msg) h += `<p class="wlmsg" role="alert">${esc(msg)}</p>`;
    box.innerHTML = h;
    if (at && !busy) { box.querySelector(`[data-a="${at}"]`)?.focus({ preventScroll: true }); at = null; }
  }

  on(box, 'click', e => {
    const k = e.target.closest('button')?.dataset.a; if (!k || busy) return;
    if (k === 'no' && rows[sym]?.owns !== false) put({ owns: false, paid: null, shares: null, budget: null });
    else if (k === 'yes' && !rows[sym]?.owns) put({ owns: true, paid: null, shares: null, budget: null });
    else if (k === 'clear') put(null);
  });
  on(box, 'submit', e => {
    e.preventDefault(); if (busy) return;
    const next = { ...rows[sym] };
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
    put(next);
  });

  load();
  return {
    /** @returns {import('@/lib/chart-rules/position').Position | null} */
    get: s => rows[s] || null,
    /** The open stock's part of all the stocks they entered, or null when there is nothing to compare. */
    weight(s) {
      const list = held();
      if (list.length < 2 || !rows[s]?.shares || list.some(x => !quotes[x])) return null;
      const worth = x => rows[x].shares * quotes[x].price;
      return { share: worth(s) / list.reduce((t, x) => t + worth(x), 0), fund: quotes[s].fund };
    },
    setCurrent(s, canSave = true) { if (s === sym && canSave === saved) return; sym = s; saved = canSave; msg = ''; paint(); },
    dispose() { disposed = true; },
  };
}
