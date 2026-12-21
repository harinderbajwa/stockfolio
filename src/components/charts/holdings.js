// The "Do you own this stock?" question on the Trade signal card. Answering is optional:
// without an answer the card shows the general signal. Answers live in public.holdings,
// limited to their owner by RLS, and the alert emails use them too.
import { createClient } from '@/lib/supabase/client';

/**
 * @param {HTMLElement} box
 * @param {{ esc: (s: any) => string, on: Function, onChange: () => void }} ctx onChange runs when the open stock's answer changes
 */
export function mountHoldings(box, ctx) {
  const { esc, on, onChange } = ctx;
  const db = createClient();
  const rows = {}; // symbol -> { owns, paid }
  let ready = false, session = false, busy = false, msg = '', disposed = false;
  let sym = '', saved = true, at = null; // at: the control to give focus back to after a save

  async function load() {
    const { data, error } = await db.from('holdings').select('symbol, owns, paid').limit(1000);
    if (disposed) return;
    ready = true;
    if (error) { session = true; if (!['42P01', 'PGRST205'].includes(error.code)) msg = 'Could not load your saved answers. Reload the page to try again.'; }
    else for (const r of data) rows[r.symbol] = { owns: r.owns, paid: r.paid == null ? null : +r.paid };
    paint();
    if (rows[sym]) onChange();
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
  }

  function paint() {
    if (!ready || !sym) { box.innerHTML = ''; return; }
    if (box.contains(document.activeElement)) at = document.activeElement.dataset.a;
    const a = rows[sym], dis = busy ? 'disabled' : '';
    let h = `<div class="q"><span id="sf-own">Do you own ${esc(sym)}?</span><div class="seg" role="group" aria-labelledby="sf-own">`
      + `<button type="button" data-a="no" aria-pressed="${a?.owns === false}" ${dis}>No</button><button type="button" data-a="yes" aria-pressed="${a?.owns === true}" ${dis}>Yes</button></div></div>`;
    if (!a) h += '<p class="d">Optional. Your answer makes the advice fit you.</p>';
    if (a?.owns) h += `<form novalidate><label for="sf-paid">Price you paid per share <small>optional</small></label><span class="paid"><span aria-hidden="true">$</span>`
      + `<input id="sf-paid" data-a="paid" type="text" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${a.paid ?? ''}" ${dis}><button type="submit" data-a="save" ${dis}>Save</button></span></form>`;
    if (a) h += `<p class="d"><button type="button" class="quiet" data-a="clear" ${dis}>Clear my answer</button></p>`;
    if (a && (session || !saved)) h += `<p class="d">${saved ? 'Kept until you close this page. To save it, the holdings migration must be run in Supabase.' : 'Kept until you close this page, like the imported file.'}</p>`;
    if (msg) h += `<p class="wlmsg" role="alert">${esc(msg)}</p>`;
    box.innerHTML = h;
    if (at && !busy) { box.querySelector(`[data-a="${at}"]`)?.focus({ preventScroll: true }); at = null; }
  }

  on(box, 'click', e => {
    const k = e.target.closest('button')?.dataset.a; if (!k || busy) return;
    if (k === 'no' && rows[sym]?.owns !== false) put({ owns: false, paid: null });
    else if (k === 'yes' && !rows[sym]?.owns) put({ owns: true, paid: null });
    else if (k === 'clear') put(null);
  });
  on(box, 'submit', e => {
    e.preventDefault(); if (busy) return;
    const text = box.querySelector('[data-a="paid"]').value.replace(/[$,\s]/g, '');
    const paid = text === '' ? null : +text;
    if (paid != null && !(paid > 0 && paid < 1e7)) {
      box.querySelector('.wlmsg')?.remove();
      box.insertAdjacentHTML('beforeend', '<p class="wlmsg" role="alert">Enter a price above zero, such as 182.50.</p>');
      return;
    }
    put({ owns: true, paid });
  });

  load();
  return {
    /** @returns {{ owns: boolean, paid: number | null } | null} */
    get: s => rows[s] || null,
    setCurrent(s, canSave = true) { if (s === sym && canSave === saved) return; sym = s; saved = canSave; msg = ''; paint(); },
    dispose() { disposed = true; },
  };
}
