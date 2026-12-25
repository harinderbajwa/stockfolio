// "Buy in parts" under the trade signal, for a rising stock someone wants to own: a third now,
// the rest a month apart or sooner after a drop, with an email when a part is due. The thinking is
// in src/lib/chart-rules/parts.js. Plans live in public.buy_plans, limited to their owner by RLS.
import { createClient } from '@/lib/supabase/client';
import { PARTS, PARTS_DROP, PARTS_TEST, dropPrice, monthLater, nyToday, partDue, partWords } from '@/lib/chart-rules/parts';

const NO_TABLE = ['42P01', 'PGRST205'];
const usd = v => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(v);
const price2 = v => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(v);
const date = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/**
 * @param {HTMLElement} box
 * @param {{ esc: (s: any) => string, on: Function, onState: (s: { label: string, due: boolean, plan: string } | null) => void }} ctx onState says in a few words where
 *   the plan stands (`plan`: the same without telling them to buy, empty without a plan), or null when there is no plan and nothing to offer
 */
export function mountParts(box, ctx) {
  const { esc, on } = ctx;
  const db = createClient();
  let plans = null, broken = '', mail = null; // mail: { email, prompt }, whether and how fast emails go out
  let x = null, open = '', scroll = false, busy = false, msg = '', finished = '', shown = '', disposed = false;

  async function load() {
    const { data, error } = await db.from('buy_plans').select('symbol, amount, parts_done, next_on, dip_price, sent_at');
    if (disposed) return;
    if (error) broken = NO_TABLE.includes(error.code) ? 'Reminders are not set up yet: run the buy plans migration in Supabase.' : 'Could not load your plans. Reload the page to try again.';
    plans = Object.fromEntries((data || []).map(r => [r.symbol, { ...r, amount: r.amount == null ? null : +r.amount, dip_price: +r.dip_price }]));
    paint();
  }
  async function loadMail() {
    if (mail) return;
    mail = {};
    mail = await fetch('/api/alerts/status').then(r => r.ok ? r.json() : {}).catch(() => ({}));
    if (!disposed) paint();
  }

  const step = (n, state, when, what) => `<li class="${state}"><h3><span aria-hidden="true">${state === 'done' ? '✓' : n}</span>${when}</h3><p class="ans">${what}</p></li>`;
  const btn = (a, label, cls = '') => `<button type="button" class="${cls}" data-a="${a}" ${busy ? 'disabled' : ''}>${label}</button>`;
  /** When emails go out, or that they do not. */
  const mailLine = () => mail?.email === false ? '<p class="d">Email is not set up on this site yet, so come back on that day.</p>'
    : mail?.email ? '<p class="d">We will email you when the next part is due.</p>' : '';

  function offer() {
    const today = nyToday(), next = monthLater(today), part = esc(partWords(x.amount, null, usd));
    return `<ol>${step(1, '', 'Now', esc(partWords(x.amount, x.now, usd)))}`
      + step(2, '', `${date(next)}, or sooner if it falls to ${price2(dropPrice(x.now))}`, part)
      + step(3, '', 'A month after that, or sooner if it falls again', part) + '</ol>'
      + (x.amount ? '' : '<p class="d">Answer “Do you own it?” and add how much you would invest to see dollars here.</p>')
      + (broken ? `<p class="d">${esc(broken)}</p>` : plans ? `<p class="go">${btn('start', 'I bought part 1, remind me')}</p>${mailLine()}` : '');
  }
  function active(p) {
    const due = p.sent_at ? 'sent' : partDue(p, nyToday(), x.now), n = p.parts_done + 1, part = esc(partWords(p.amount, due ? x.now : null, usd));
    let h = '<ol>';
    for (let i = 1; i <= PARTS; i++) h += i < n ? step(i, 'done', `Part ${i}`, 'Bought')
      : i === n ? step(i, '', due ? 'Time for this part' : `${date(p.next_on)}, or sooner if it falls to ${price2(p.dip_price)}`, part)
        : step(i, '', 'A month after that, or sooner if it falls again', esc(partWords(p.amount, null, usd)));
    h += '</ol>';
    if (!x.rising) h += '<p class="d">The chart is no longer going up overall. There is no rush to buy the next part. Check first whether you still want to own more.</p>';
    return h + `<p class="go">${btn('bought', `I bought part ${n}`)}${btn('stop', 'Stop this plan', 'quiet')}</p>${due ? '' : mailLine()}`;
  }

  let told = '';
  function tell(p) {
    const due = !!p && !!(p.sent_at || partDue(p, nyToday(), x.now)), offered = x?.offer && finished !== x.sym;
    const s = p ? { label: due ? `Time to buy part ${p.parts_done + 1}` : `Buying in parts: ${p.parts_done} of ${PARTS}`, due, plan: due ? `Part ${p.parts_done + 1} is due` : `Part ${p.parts_done + 1} on ${date(p.next_on)}` } : offered ? { label: 'Buy in parts', due, plan: '' } : null;
    if (JSON.stringify(s) !== told) { told = JSON.stringify(s); ctx.onState(s); }
  }
  function paint() {
    const p = x && plans?.[x.sym];
    tell(p);
    if (!x || (!p && !(x.offer && finished !== x.sym) && !msg)) { box.hidden = true; box.innerHTML = shown = ''; return; }
    const on = open === x.sym, due = p && (p.sent_at || partDue(p, nyToday(), x.now));
    const hint = on ? 'Hide' : p ? (due ? `Time for part ${p.parts_done + 1}` : `${p.parts_done} of ${PARTS} bought, next ${date(p.next_on)}`) : 'A third now, the rest over two months';
    let h = p || (x.offer && finished !== x.sym) ? `<button type="button" class="start" data-a="open" aria-expanded="${on}"><b>Buy in parts</b><small>${hint}</small></button>` : '';
    if (on && h) {
      const T = PARTS_TEST;
      h += p ? active(p) : offer();
      h += `<p class="sofar"><b>Good to know</b>This makes a bad start hurt less. It is not a way to earn more.</p><details data-more="why"><summary>More</summary>`
        + `<p>We tested this on 164 large US stocks, 2012 to 2026. After six months, three parts had gained ${T.parts.gain}% on average, and buying all at once ${T.once.gain}%. In a bad case (1 in 20), three parts lost ${T.parts.bad}% or more, and all at once ${T.once.bad}% or more.</p>`
        + `<p>The next part comes early when the price falls ${PARTS_DROP * 100}% below your last purchase. You place every order yourself; we only remind you.${mail?.email ? mail.prompt ? ' While the market is open we check every minute.' : ' We check once each trading day, after the market closes.' : ''}</p></details>`;
    }
    if (msg) h += `<p class="wlmsg ok" role="status">${esc(msg)}</p>`;
    box.hidden = false;
    if (h === shown) return; // nothing new, so leave what they opened alone
    const act = box.contains(document.activeElement) ? document.activeElement.dataset.a || 'open' : '';
    const more = !!box.querySelector('details[open]');
    box.innerHTML = shown = h;
    if (more) box.querySelector('details')?.setAttribute('open', '');
    if (act) (box.querySelector(`[data-a="${act}"]:not([disabled])`) || box.querySelector('.start'))?.focus({ preventScroll: true });
    if (scroll && on) { scroll = false; box.scrollIntoView({ block: 'start' }); }
  }

  async function save(run, done) {
    const s = x.sym;
    busy = true; msg = ''; paint();
    const { error } = await run(s);
    if (disposed) return;
    busy = false;
    if (error) { if (x?.sym === s) msg = /100 plans/.test(error.message) ? 'You can keep up to 100 plans.' : 'Could not save that. Try again.'; }
    else { const text = done(s); if (x?.sym === s) msg = text || ''; }
    paint();
  }
  const put = next => save(s => db.from('buy_plans').upsert({ symbol: s, ...next }, { onConflict: 'user_id,symbol' }), s => { plans[s] = { symbol: s, ...next, sent_at: null }; });
  on(box, 'click', e => {
    const a = e.target.closest('button')?.dataset.a; if (!a || !x || busy) return;
    const p = plans?.[x.sym], after = { next_on: monthLater(nyToday()), dip_price: dropPrice(x.now) };
    if (a === 'open') { open = open === x.sym ? '' : x.sym; msg = ''; paint(); if (open) loadMail(); }
    if (a === 'start') put({ amount: x.amount, parts_done: 1, ...after });
    if (a === 'bought' && p) {
      if (p.parts_done + 1 < PARTS) put({ amount: p.amount, parts_done: p.parts_done + 1, ...after });
      else { open = ''; save(s => db.from('buy_plans').delete().eq('symbol', s), s => { delete plans[s]; finished = s; return 'All three parts are bought. Nothing else to do.'; }); }
    }
    if (a === 'stop') save(s => db.from('buy_plans').delete().eq('symbol', s), s => { delete plans[s]; return 'Plan stopped. You will not get reminders for it.'; });
  });

  load();
  return {
    /** Shows the plan for this stock, or the offer when `offer` is true. Null takes it away. */
    show(next) {
      if (next?.sym !== x?.sym) msg = finished = '';
      x = next; paint();
      if (x && open === x.sym) loadMail();
    },
    /** Opens it now, and brings it into view. */
    open() { if (x) { open = x.sym; paint(); loadMail(); box.scrollIntoView({ block: 'nearest' }); } },
    /** Opens it as soon as this stock's figures are in. */
    openFor(sym) { open = sym; scroll = true; },
    dispose() { disposed = true; },
  };
}
