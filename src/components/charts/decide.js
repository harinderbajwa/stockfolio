// "Help me decide" under the trade signal, for a stock someone owns that is falling. Four
// questions with the answers filled in, then one plain line. The thinking is in
// src/lib/chart-rules/decide.js and src/lib/advice/decide.js; headlines and earnings dates come from /api/news. The price
// they pick lives in public.price_alerts, limited to its owner by RLS, and the alert job emails once.
import { createClient } from '@/lib/supabase/client';
import { conclusion } from '@/lib/advice/decide';
import { dropAnswer, earningsAnswer } from '@/lib/chart-rules/decide';
import { GROUP_TEST } from '@/lib/chart-rules/group';
import { gainWords } from '@/lib/chart-rules/position';

const NO_TABLE = ['42P01', 'PGRST205'];
const usd = v => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: v >= 1000 ? 0 : 2 }).format(v);
const price2 = v => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(v);
const pct = v => `${v < 0 ? '−' : '+'}${(Math.abs(v) * 100).toFixed(1)}%`;
const date = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const since = secs => { const h = Math.max(1, Math.round((Date.now() / 1000 - secs) / 3600)); return h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`; };
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

/**
 * @param {HTMLElement} box
 * @param {{ esc: (s: any) => string, on: Function, tab?: (() => boolean) | null }} ctx tab: says whether the tab it has to itself is
 *   open. Without it, it opens and closes with its own button
 */
export function mountDecide(box, ctx) {
  const { esc, on } = ctx;
  const db = createClient();
  const got = {}; // symbol -> { news, earnings, email, prompt }, or 'loading'
  let x = null, open = '', scroll = false; // x: the stock and its figures; open: the symbol it is open for
  let picks = null, broken = '', busy = false, msg = '', draft = null, shown = '', disposed = false;

  const isOpen = () => ctx.tab ? ctx.tab() : open === x.sym;
  async function loadPicks() {
    const { data, error } = await db.from('price_alerts').select('symbol, price, sent_at');
    if (disposed) return;
    if (error) broken = NO_TABLE.includes(error.code) ? 'Price emails are not set up yet: run the price alerts migration in Supabase.' : 'Could not load your price emails. Reload the page to try again.';
    picks = Object.fromEntries((data || []).map(r => [r.symbol, { price: +r.price, sent: r.sent_at }]));
    paint();
  }
  async function loadNews(sym) {
    if (got[sym]) return;
    got[sym] = 'loading';
    const r = await fetch('/api/news/' + encodeURIComponent(sym)).then(a => a.ok ? a.json() : null).catch(() => null);
    if (disposed) return;
    got[sym] = r || { news: null, earnings: null, email: null };
    paint();
  }

  /** One question: its answer in a few words, a picture or figures, and more on request. */
  const step = (n, question, answer, body, more = '') => `<li><h3><span aria-hidden="true">${n}</span>${question}</h3><p class="ans">${answer}</p>${body}${more && `<details data-more="${n}"><summary>More</summary>${more}</details>`}</li>`;

  function dropStep() {
    const c = x.drop;
    if (!c) return step(1, 'Is it just this stock?', 'Could not compare it with the market', '');
    const top = Math.max(Math.abs(c.stock), Math.abs(c.market), 0.05);
    const bar = (name, v) => `<div class="cmpbar"><span>${esc(name)}</span><span class="tr"><i class="${v < 0 ? 'dn' : 'up'}" style="width:${Math.max(1, Math.abs(v) / top * 100).toFixed(1)}%"></i></span><b>${pct(v)}</b></div>`;
    return step(1, 'Is it just this stock?', dropAnswer(c), bar(x.sym, c.stock) + bar('Market', c.market) + (c.group ? bar(`Its industry${c.group.tested ? '' : '*'}`, c.group.move) : ''),
      (c.group ? groupNote(c.group) : '') + `<p>Both are counted from ${esc(date(c.since))}, when ${esc(x.sym)} was at its recent high. The market is the 500 largest US companies (SPY). If everything falls together, the drop may say little about the company.</p>`);
  }
  /** What its industry bar stands for, and whether it counts in the answer. */
  function groupNote(g) {
    const name = g.name.charAt(0).toUpperCase() + g.name.slice(1);
    return `<p>The industry bar is ${esc(g.name)} (${esc(g.fund)}). ` + (g.suggested != null
      ? `${esc(x.sym)} usually moves about ${g.beta.toFixed(1)} times as much as they do, so that alone would suggest ${pct(g.suggested)}. In ${GROUP_TEST.falls.toLocaleString('en-US')} past falls this came closer than the market did ${GROUP_TEST.closer} times in 100.</p>`
      : g.tested ? 'There is too little history to use it in the answer.</p>' : `*${esc(name)} did not explain falls clearly better than the market in our test, so this bar does not count in the answer.</p>`);
  }
  function newsStep() {
    const g = got[x.sym], q = 'Is there news?';
    if (!g || g === 'loading') return step(2, q, 'Looking for headlines…', '');
    const e = g.earnings && !x.weight?.fund ? earningsAnswer(g.earnings, today()) : null, list = g.news || [];
    const item = n => `<li><a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a><small>${esc(n.publisher)} · ${since(n.at)}</small></li>`;
    const answer = e ? `${esc(e.text)} <small>${esc(date(e.day))}</small>` : list.length ? `Latest headline${list.length > 1 ? 's' : ''}` : g.news ? 'No headlines in the last two weeks' : 'Could not load headlines right now';
    const body = list.length ? `<ul class="heads">${item(list[0])}</ul>` : '';
    const more = (list.length > 1 ? `<ul class="heads">${list.slice(1).map(item).join('')}</ul>` : '')
      + (x.weight?.fund ? '' : `<p>${g.earnings ? e ? 'Companies report their earnings every three months. The price often jumps up or down on that day.' : 'No earnings date is listed. Companies often announce it only a few weeks before.' : 'Could not load the earnings date right now.'}</p>`)
      + `<p>Headlines are from Yahoo Finance and can be opinions. <a href="https://finance.yahoo.com/quote/${encodeURIComponent(x.sym)}/news" target="_blank" rel="noopener noreferrer">See all</a></p>`;
    return step(2, q, answer, body, more);
  }
  function stakeStep() {
    const q = 'How much is at stake for you?', { pos, weight, gain, price } = x;
    if (!pos.shares) return step(3, q, `Add how many shares you own ${ctx.tab ? 'under “Yours”' : 'in the trade signal'} to see this`, gain == null ? '' : `<p>You are ${gainWords(gain)}.</p>`);
    const worth = pos.shares * price, part = weight && (weight.share < 0.01 ? 'under 1%' : `${Math.round(weight.share * 100)}%`);
    const result = gain == null ? '' : `${gain < 0 ? 'Down' : 'Up'} ${usd(Math.abs(price - pos.paid) * pos.shares)} since you bought`;
    return step(3, q, part ? `${usd(worth)}, ${part} of your stocks` : `${usd(worth)}`,
      (weight ? `<div class="part" aria-hidden="true"><i style="width:${Math.max(1, weight.share * 100).toFixed(1)}%"></i></div>` : '') + (result ? `<p>${result}.</p>` : ''));
  }
  /** What getting out at a price would mean, in dollars when we know the shares. */
  function atPrice(p) {
    const { pos, price } = x;
    if (!(p > 0) || p >= price) return '';
    const less = pos.shares ? `${usd((price - p) * pos.shares)} less than today` : `${pct(p / price - 1).slice(1)} less than today`;
    const total = !pos.paid ? '' : pos.shares ? `, and be ${p < pos.paid ? 'down' : 'up'} ${usd(Math.abs(p - pos.paid) * pos.shares)} in total` : `, and be ${gainWords(p / pos.paid - 1)}`;
    return `At ${price2(p)} you would have ${less}${total}.`;
  }
  function priceStep() {
    const q = 'Where would you get out?', mine = picks?.[x.sym], set = mine && !mine.sent, g = got[x.sym];
    const why = x.idea.chart ? 'the last low on the chart' : '10% below today';
    let h = `<p class="d">A limit you choose while you are calm, not a signal to sell.</p><p data-at>${esc(atPrice(set ? mine.price : typed()))}</p>`;
    if (set) h += `<p class="on"><span aria-hidden="true">🔔</span> We will email you once if it falls to ${price2(mine.price)}. <button type="button" data-a="off" ${busy ? 'disabled' : ''}>Remove</button></p>`;
    else {
      const can = picks && !broken && g?.email;
      h += `<form novalidate><label for="sf-out">Your price</label><span class="amt"><span aria-hidden="true">$</span><input id="sf-out" type="text" inputmode="decimal" autocomplete="off" value="${esc(draft ?? x.idea.price.toFixed(2))}"></span>`
        + (can ? `<button type="submit" ${busy ? 'disabled' : ''}>Email me there</button>` : '') + '</form>';
      if (broken) h += `<p class="d">${esc(broken)}</p>`;
      else if (g && g !== 'loading' && g.email === false) h += '<p class="d">Email alerts are not set up on this site yet.</p>';
    }
    if (msg) h += `<p class="wlmsg" role="alert">${esc(msg)}</p>`;
    return step(4, q, set ? `Your price: ${price2(mine.price)}` : `One idea: ${price2(x.idea.price)}, ${why}`, h,
      '<p>It is about how much you can accept losing. It is not a way to earn more: when we tested selling rules on past prices, none did better than simply holding.</p>'
      + `<p>${g?.prompt ? 'While the market is open we check every minute, so the email goes out within a few minutes.' : 'We check once each trading day, after the market closes.'} A sudden drop can go straight past your price.</p>`);
  }
  const typed = () => draft == null ? x.idea.price : +draft.replace(/[$,\s]/g, '');

  function paint() {
    if (!x) { box.hidden = true; box.innerHTML = shown = ''; return; }
    const on = isOpen();
    let h = ctx.tab ? '' : `<button type="button" class="start" data-a="open" aria-expanded="${on}"><b>Help me decide</b><small>${on ? 'Hide' : '4 quick questions, answered for you'}</small></button>`;
    if (on) {
      const g = got[x.sym], report = g?.earnings && !x.weight?.fund ? earningsAnswer(g.earnings, today()) : null;
      h += `<ol>${dropStep()}${newsStep()}${stakeStep()}${priceStep()}</ol>`
        + `<p class="sofar"><b>In short</b>${esc(conclusion({ sym: x.sym, drop: x.drop, share: x.weight?.share ?? null, fund: !!x.weight?.fund, report }))}</p>`;
    }
    box.hidden = false;
    if (h === shown) return; // nothing new, so leave what they opened or are typing alone
    const at = box.contains(document.activeElement) ? document.activeElement : null, input = at?.id === 'sf-out' ? [at.selectionStart, at.selectionEnd] : null, act = at?.dataset.a;
    const more = [...box.querySelectorAll('details[open]')].map(d => d.dataset.more);
    box.innerHTML = shown = h;
    more.forEach(n => box.querySelector(`details[data-more="${n}"]`)?.setAttribute('open', ''));
    if (input && box.querySelector('#sf-out')) { const i = box.querySelector('#sf-out'); i.focus({ preventScroll: true }); i.setSelectionRange(...input); }
    else if (at) (box.querySelector(`[data-a="${act}"]`) || box.querySelector('.start, form button'))?.focus({ preventScroll: true });
    if (scroll && on) { scroll = false; box.scrollIntoView({ block: 'start' }); }
  }
  function start() { if (!picks) loadPicks(); loadNews(x.sym); }

  async function save(fn, done) {
    const s = x.sym;
    busy = true; msg = ''; paint();
    const { error } = await fn(s);
    if (disposed) return;
    busy = false;
    if (error) msg = /100 price alerts/.test(error.message) ? 'You can keep up to 100 price alerts.' : 'Could not save that. Try again.';
    else done(s);
    paint();
  }
  on(box, 'click', e => {
    const a = e.target.closest('button')?.dataset.a; if (!a || !x || busy) return;
    if (a === 'open') { open = open === x.sym ? '' : x.sym; paint(); if (open) start(); }
    if (a === 'off') save(s => db.from('price_alerts').delete().eq('symbol', s), s => { delete picks[s]; });
  });
  on(box, 'input', e => {
    if (e.target.id !== 'sf-out') return;
    draft = e.target.value;
    box.querySelector('[data-at]').textContent = atPrice(typed());
  });
  on(box, 'submit', e => {
    e.preventDefault(); if (!x || busy) return;
    const p = Math.round(typed() * 10000) / 10000;
    if (!(p > 0 && p < x.now)) { msg = `Enter a price below today's ${price2(x.now)}.`; paint(); return; }
    save(s => db.from('price_alerts').upsert({ symbol: s, price: p }, { onConflict: 'user_id,symbol' }), s => { picks[s] = { price: p, sent: null }; draft = null; });
  });

  return {
    /** Shows the check for a falling stock with these figures, or takes it away with null. */
    show(next) {
      if (next?.sym !== x?.sym) { draft = null; msg = ''; }
      x = next; paint();
      if (x && isOpen()) start();
    },
    /** Fills it in when its tab opens. */
    open() { if (x) { paint(); start(); } },
    /** Opens it as soon as this stock's figures are in. */
    openFor(sym) { open = sym; scroll = true; },
    dispose() { disposed = true; },
  };
}
