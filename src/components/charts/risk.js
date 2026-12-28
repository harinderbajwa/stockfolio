// "How bumpy is it?": a calm-to-bumpy label with a picture of the ground, and the prices the stock is
// likely to stay between for a week, a month and three months. And "Coming up": the next earnings report
// with its usual jump, and the US economic reports of the next seven days. The thinking and the test
// results are in src/lib/chart-rules/risk.js and events.js; dates come from /api/earnings and
// /api/economic.
import { daysBetween } from '@/lib/chart-rules/decide';
import { EVENT_TEST, MONTH, readRange, WEEK } from '@/lib/chart-rules/events';
import { CRASH, earningsMove, readRisk, RIDES, RISK_TEST } from '@/lib/chart-rules/risk';

const date = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
/** Estimates in round dollars, or in cents for a cheap stock: more digits would look too exact. */
const about = v => '$' + v.toLocaleString('en-US', v < 20 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 });
const pct = v => `${(v * 100).toFixed(v < 0.0995 ? 1 : 0)}%`;

/**
 * @param {HTMLElement} box the "How bumpy is it?" part of the page
 * @param {HTMLElement} soon the "Coming up" part
 * @param {{ esc: (s: any) => string, onRead: (x: { ride: string, soon: string }) => void }} ctx onRead gets both answers in a few words
 */
export function mountRisk(box, soon, ctx) {
  const { esc } = ctx, card = box.closest('.risk'), soonCard = soon.closest('.risk');
  const got = {}; // symbol -> { past, next }, null when it could not be loaded, or 'loading'
  let x = null, shown = '', soonShown = '', disposed = false;
  let econ; // days with US reports, null when they could not be loaded, or 'loading'

  async function loadReports(sym) {
    if (sym in got) return;
    got[sym] = 'loading';
    const r = await fetch('/api/earnings/' + encodeURIComponent(sym)).then(a => a.ok ? a.json() : null).catch(() => null);
    if (disposed) return;
    got[sym] = r;
    paint();
  }

  async function loadEconomic() {
    if (econ) return;
    econ = 'loading';
    const r = await fetch('/api/economic').then(a => a.ok ? a.json() : null).catch(() => null);
    if (disposed) return;
    econ = r;
    paint();
  }

  function rideBlock(r) {
    return `<div class="art ground" style="--pic: var(--ride-${r.step + 1})" aria-hidden="true"></div><div class="ridewords"><p class="stance"><b>${r.ride.name}</b></p><div class="ride" aria-hidden="true">${RIDES.map((_, i) => `<i class="${i <= r.step ? 'on' : ''}"></i>`).join('')}</div>`
      + `<p class="lead1">${x.fund === false ? `About ${r.ride.odds} stocks like this fell 20% or more within six months. When the crash of March 2020 came, it was about ${CRASH.odds}, however calm the stock.` : 'This is how much the price has jumped around over the past year.'}</p></div>`;
  }
  /** The prices for each time, as a table with a bar for each. The bars share one scale, so they widen from today's price. */
  function rangeBlock(r) {
    const g = got[x.sym], known = x.fund || (g && g !== 'loading');
    const short = (name, n) => {
      const s = known && readRange(x.daily, x.price, n, x.fund ? null : g);
      return s ? [name, s, s.report ? 'with an earnings report' : s.sure ? '' : 'if no earnings report comes'] : null;
    };
    const rows = [short('In a week', WEEK), short('In a month', MONTH), ['In three months', r, '']].filter(Boolean);
    const lo = Math.min(...rows.map(([, s]) => s.low)), hi = Math.max(...rows.map(([, s]) => s.high)), at = v => ((v - lo) / (hi - lo) * 100).toFixed(1);
    const row = ([name, s, note]) => `<tr><th scope="row">${name}${note ? `<small>${note}</small>` : ''}</th>`
      + `<td class="reach" aria-hidden="true"><span><i style="left:${at(s.low)}%;right:${(100 - at(s.high)).toFixed(1)}%"></i><b class="ball" style="left:${at(x.price)}%"></b></span></td>`
      + `<td><b>${about(s.low)}</b> to <b>${about(s.high)}</b></td></tr>`;
    return `<div class="ranges"><h3>Likely price</h3><table class="spans"><tbody>${rows.map(row).join('')}</tbody></table>`
      + `<p class="d">The ball is today’s price, ${esc(x.money(x.price))}. Ranges like these have been right about 8 times in 10. <a href="/scorecard">See how we are doing now</a></p></div>`;
  }
  function earningsBlock() {
    if (x.fund !== false) return '';
    const g = got[x.sym], head = '<h3>Its earnings report</h3>';
    if (g === undefined || g === 'loading') return head + '<p class="d">Looking up past reports…</p>';
    if (!g) return head + '<p class="d">Could not load past reports right now.</p>';
    const m = earningsMove(x.daily, g.past), n = g.next ? daysBetween(today(), g.next) : null;
    const when = n == null ? '<p>The date of the next report is not known yet.</p>' : `<p>Next report: <b>${esc(date(g.next))}</b>${n === 0 ? ', today' : n === 1 ? ', tomorrow' : n <= 14 ? `, in ${n} days` : ''}.</p>`;
    if (!m) return head + when + '<p class="d">Not enough past reports to say how much it usually moves.</p>';
    return head + when + `<p>The price usually moves about <b>${pct(m.usual)}</b>, up or down.</p>`
      + `<p class="d">Average of its last ${m.count} reports. The biggest was ${pct(m.biggest)}.</p>`;
  }

  function economicBlock() {
    const head = '<h3>US economic reports, next 7 days</h3>';
    if (econ === undefined || econ === 'loading') return head + '<p class="d">Looking up the dates…</p>';
    if (!econ) return head + '<p class="d">Could not load the dates right now.</p>';
    const days = econ.filter(d => d.day >= today());
    if (!days.length) return head + '<p class="d">None of the main ones.</p>';
    const name = d => ({ 0: 'Today', 1: 'Tomorrow' })[daysBetween(today(), d)] ?? new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
    return head + `<dl class="days">${days.map(d => `<dt>${name(d.day)}</dt><dd>${esc(d.names.join(', '))}</dd>`).join('')}</dl>`
      + '<p class="d">These can move the whole market. In our tests they were not a reliable reason to expect a bigger day, so they do not change the price ranges.</p>';
  }

  /** Puts new text in one of the two, leaving what they opened alone. */
  function fill(el, h) {
    const open = !!el.querySelector('details[open]'), focus = el.contains(document.activeElement);
    el.innerHTML = h;
    if (open) el.querySelector('details')?.setAttribute('open', '');
    if (focus) el.querySelector('summary')?.focus({ preventScroll: true });
  }
  let told = '';
  function soonWords() {
    const g = x && got[x.sym], n = g?.next ? daysBetween(today(), g.next) : null;
    if (x?.fund === false && n != null && n >= 0) return n === 0 ? 'Earnings today' : n === 1 ? 'Earnings tomorrow' : `Earnings ${date(g.next)}`;
    const days = Array.isArray(econ) ? econ.filter(d => d.day >= today()) : null;
    return !days ? 'Dates' : days.length ? `US reports on ${days.length} day${days.length === 1 ? '' : 's'}` : 'Nothing big this week';
  }
  /** The likely prices in a week, once we know whether an earnings report comes in it. */
  function week() {
    const g = x && got[x.sym];
    return x && (x.fund || (g && g !== 'loading')) ? readRange(x.daily, x.price, WEEK, x.fund ? null : g) : null;
  }
  function paint() {
    const r = x && readRisk(x.daily, x.price);
    card.hidden = !r; soonCard.hidden = !x;
    const T = RISK_TEST, E = EVENT_TEST;
    const h = !r ? '' : rideBlock(r) + rangeBlock(r)
      + `<details><summary>How we know</summary><p>We tested the three-month range on ${T.stocks} US stocks, ${T.from} to ${T.to}. The price was inside it ${T.inside}% of the time. In the 2008 crash it was ${T.crash}%.</p>`
      + `<p>We tested the shorter ranges on ${E.stocks} large US stocks, ${E.from} to ${E.to}. In weeks with an earnings report the price was inside ${E.week.report}% of the time. Without counting the report it would have been ${E.before}%. In 2008 it was ${E.crash}%.</p>`
      + `<p>For the crash of 2020 we looked at ${CRASH.stocks} US stocks at each month end from August 2019 to February 2020.</p><p>The ranges say how far the price may move, not which way. Bumpy stocks can also rise fast. Companies that failed are missing from our tests, so big falls are likely a bit more common than shown.</p></details>`;
    if (h !== shown) fill(box, shown = h);
    const e = x && earningsBlock(), c = !x ? '' : (e ? `<div>${e}</div>` : '') + `<div>${economicBlock()}</div>`;
    if (c !== soonShown) fill(soon, soonShown = c);
    const said = JSON.stringify([x?.sym, r?.ride.name, soonWords(), !!week(), x && got[x.sym] === null]);
    if (x && said !== told) { told = said; ctx.onRead({ ride: r?.ride.name ?? '', soon: soonWords() }); }
  }

  return {
    /**
     * Shows both for this stock, or hides them with null. `fund` is null until we know.
     * @param {{ sym: string, daily: { t: string, c: number }[], price: number, fund: boolean | null, money: (n: number) => string } | null} next
     */
    show(next) { x = next; paint(); if (x) loadEconomic(); if (x?.fund === false) loadReports(x.sym); },
    about,
    /** The likely prices of this stock in a week, or null while we do not know. */
    week: sym => x?.sym === sym ? week() : null,
    /** Days of its past reports and the next one, or null while we do not know. */
    reports: sym => { const g = got[sym]; return g && g !== 'loading' ? g : null; },
    /** The same for a likely range: null for a fund, which has none, and a word while we do not know. */
    calendar: sym => { const g = got[sym]; return x?.sym !== sym || x.fund == null ? 'loading' : x.fund ? null : g === null ? 'failed' : !g || g === 'loading' ? 'loading' : g; },
    dispose() { disposed = true; },
  };
}
