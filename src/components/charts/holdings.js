// "Do you own this stock?" on Charts, a yes or a no. How many shares and what they paid are on the Portfolio
// page only, and this page does not even load them: its research is the same for every member. Answers live in
// public.holdings, limited to their owner by RLS. Stocks in a connected brokerage account
// (public.imported_positions) are filled in from there.
import { createClient } from '@/lib/supabase/client';

/** The table is not there: the migration has not been run. */
const NO_TABLE = ['42P01', 'PGRST205'];

/**
 * @param {HTMLElement} box
 * @param {{ esc: (s: any) => string, on: Function, onChange: () => void, onReady: () => void }} ctx onChange runs when the open stock's answer changes, onReady once the saved answers are in
 */
export function mountHoldings(box, ctx) {
  const { esc, on, onChange } = ctx;
  const db = createClient();
  const rows = {}; // what they answered: symbol -> true or false
  let fromBroker = {}; // symbol -> the names of the brokers that hold it
  let ready = false, session = false, busy = false, msg = '', disposed = false;
  let sym = '', saved = true, at = null; // at: the control to give focus back to after a save

  async function load() {
    const { data, error } = await db.from('holdings').select('symbol, owns').limit(1000);
    if (disposed) return;
    if (error) { session = true; if (!NO_TABLE.includes(error.code)) msg = 'Could not load your saved answers. Reload the page to try again.'; }
    else for (const r of data) rows[r.symbol] = r.owns;
    await loadBroker();
    if (disposed) return;
    ready = true;
    paint();
    if (pos(sym)) onChange(); else ctx.onReady();
    // Bring connections up to date if they are due, then show what changed.
    const r = await fetch('/api/connections/sync', { method: 'POST' }).then(x => x.ok ? x.json() : null).catch(() => null);
    if (!r?.updated || disposed) return;
    await loadBroker();
    if (disposed) return;
    paint();
    onChange();
  }
  async function loadBroker() {
    const { data, error } = await db.from('imported_positions').select('symbol, brokers').limit(1000);
    if (!error) fromBroker = Object.fromEntries(data.map(r => [r.symbol, r.brokers?.length ? r.brokers : ['Robinhood']]));
  }
  /** An imported CSV chart is not the real stock, so the account has nothing to say about it. */
  const imported = s => s === sym && !saved ? null : fromBroker[s];
  const pos = s => imported(s) ? { owns: true } : s in rows ? { owns: rows[s] } : null;

  /** Saves the answer for the open stock. A no also clears its shares and price: the database keeps none for a stock nobody owns. */
  async function put(owns) {
    const s = sym;
    msg = '';
    if (saved && !session) {
      busy = true; paint();
      const { error } = await db.from('holdings').upsert({ symbol: s, owns, ...(!owns && { shares: null, paid: null }) }, { onConflict: 'user_id,symbol' });
      if (disposed) return;
      busy = false;
      if (error) { if (s === sym) msg = 'Could not save that. Try again.'; paint(); return; }
    }
    rows[s] = owns;
    if (!owns && saved && !session) msg = `${s} is off your Portfolio, with the shares and price you entered for it.`;
    paint();
    if (s === sym) onChange();
  }

  function paint() {
    if (!ready || !sym) { box.innerHTML = ''; return; }
    if (box.contains(document.activeElement)) at = document.activeElement.dataset.a;
    const a = pos(sym), rh = imported(sym), dis = busy ? 'disabled' : '';
    let h = rh ? `<div class="q"><span>You own ${esc(sym)}</span></div><p class="d">From ${esc(rh.join(' and '))}.</p>`
      : `<div class="q"><span id="sf-own">Do you own ${esc(sym)}?</span><div class="seg" role="group" aria-labelledby="sf-own">`
        + `<button type="button" data-a="no" aria-pressed="${a?.owns === false}" ${dis}>No</button><button type="button" data-a="yes" aria-pressed="${a?.owns === true}" ${dis}>Yes</button></div></div>`;
    if (a?.owns && saved && !session) h += `<p class="d"><a href="/portfolio#all">Your shares and the price you paid are on Portfolio</a></p>`;
    if (a && (session || !saved)) h += `<p class="d">${saved ? 'Kept until you close this page. To save it, the holdings migration must be run in Supabase.' : 'Kept until you close this page, like the imported file.'}</p>`;
    if (msg) h += `<p class="${/^Could not/.test(msg) ? 'wlmsg' : 'd'}" role="status">${esc(msg)}</p>`;
    box.innerHTML = h;
    if (at && !busy) { box.querySelector(`[data-a="${at}"]`)?.focus({ preventScroll: true }); at = null; }
  }

  on(box, 'click', e => {
    const k = e.target.closest('button')?.dataset.a; if (!k || busy) return;
    if (rows[sym] !== (k === 'yes')) put(k === 'yes');
  });

  load();
  return {
    /** @returns {{ owns: boolean } | null} null when they have not said */
    get: pos,
    ready: () => ready,
    /** Every stock they said they own or that their account holds. */
    owned: () => [...new Set([...Object.keys(rows), ...Object.keys(fromBroker)])].filter(s => pos(s)?.owns).sort(),
    setCurrent(s, canSave = true) { if (s === sym && canSave === saved) return; sym = s; saved = canSave; msg = ''; paint(); },
    dispose() { disposed = true; },
  };
}
