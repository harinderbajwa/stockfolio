// The "How bumpy is it?" card: a calm-to-bumpy label and the prices the stock is likely to stay
// between for a week, a month and three months. And the "Coming up" card: the next earnings report
// with its usual jump, and the US economic reports of the next seven days. The thinking and the test
// results are in src/lib/chart-rules/risk.js and events.js; dates come from /api/earnings and
// /api/economic.
import { daysBetween } from '@/lib/chart-rules/decide';
import { EVENT_TEST, MONTH, readRange, WEEK } from '@/lib/chart-rules/events';
import { earningsMove, readRisk, RIDES, RISK_TEST } from '@/lib/chart-rules/risk';

const date = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
/** Estimates in round dollars, or in cents for a cheap stock: more digits would look too exact. */
const about = v => '$' + v.toLocaleString('en-US', v < 20 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 });
const pct = v => `${(v * 100).toFixed(v < 0.0995 ? 1 : 0)}%`;

/**
 * @param {HTMLElement} box the "How bumpy is it?" card
 * @param {HTMLElement} soon the "Coming up" card
 * @param {{ esc: (s: any) => string }} ctx
 */
export function mountRisk(box, soon, ctx) {
  const { esc } = ctx, card = box.closest('.card'), soonCard = soon.closest('.card');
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
    return `<p class="stance"><b>${r.ride.name}</b></p><div class="ride" aria-hidden="true">${RIDES.map((_, i) => `<i class="${i <= r.step ? 'on' : ''}"></i>`).join('')}</div>`
      + `<p class="lead1">${x.fund === false ? `About ${r.ride.odds} stocks like this fell 20% or more within six months.` : 'This is how much the price has jumped around over the past year.'}</p>`;
  }
  /** One line of the price table. `note` says what the range takes into account. */
  function row(name, r, note) {
    return `<tr><th scope="row">${name}${note ? `<small>${note}</small>` : ''}</th><td><b>${about(r.low)}</b> to <b>${about(r.high)}</b>`
      + (x.shares ? `<small>Yours: ${about(r.low * x.shares)} to ${about(r.high * x.shares)}</small>` : '') + '</td></tr>';
  }
  function rangeBlock(r) {
    const g = got[x.sym], known = x.fund || (g && g !== 'loading');
    const short = (name, n) => {
      const s = known && readRange(x.daily, x.price, n, x.fund ? null : g);
      return s ? row(name, s, s.report ? 'with an earnings report' : s.sure ? '' : 'if no earnings report comes') : '';
    };
    return `<h3>Likely price</h3><table class="spans"><tbody>${short('In a week', WEEK)}${short('In a month', MONTH)}${row('In three months', r, '')}</tbody></table>`
      + `<p class="d">Now ${esc(x.money(x.price))}. Ranges like these have been right about 8 times in 10.</p>`;
  }
  function earningsBlock() {
    if (x.fund !== false) return '';
    const g = got[x.sym], head = '<h3>Its earnings report</h3>';
    if (g === undefined || g === 'loading') return head + '<p class="d">Looking up past reports…</p>';
    if (!g) return head + '<p class="d">Could not load past reports right now.</p>';
    const m = earningsMove(x.daily, g.past), n = g.next ? daysBetween(today(), g.next) : null;
    const when = n == null ? '<p>The date of the next report is not known yet.</p>' : `<p>Next report: <b>${esc(date(g.next))}</b>${n === 0 ? ', today' : n === 1 ? ', tomorrow' : n <= 14 ? `, in ${n} days` : ''}.</p>`;
    if (!m) return head + when + '<p class="d">Not enough past reports to say how much it usually moves.</p>';
    return head + when + `<p>The price usually moves about <b>${pct(m.usual)}</b>, up or down${x.shares ? `. For you, that is about ${about(m.usual * x.price * x.shares)}` : ''}.</p>`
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

  /** Puts new text in a card, leaving what they opened alone. */
  function fill(el, h) {
    const open = !!el.querySelector('details[open]'), focus = el.contains(document.activeElement);
    el.innerHTML = h;
    if (open) el.querySelector('details')?.setAttribute('open', '');
    if (focus) el.querySelector('summary')?.focus({ preventScroll: true });
  }
  function paint() {
    const r = x && readRisk(x.daily, x.price);
    card.hidden = !r; soonCard.hidden = !x;
    const T = RISK_TEST, E = EVENT_TEST;
    const h = !r ? '' : rideBlock(r) + rangeBlock(r)
      + `<details><summary>How we know</summary><p>We tested the three-month range on ${T.stocks} US stocks, ${T.from} to ${T.to}. The price was inside it ${T.inside}% of the time. In the 2008 crash it was ${T.crash}%.</p>`
      + `<p>We tested the shorter ranges on ${E.stocks} large US stocks, ${E.from} to ${E.to}. In weeks with an earnings report the price was inside ${E.week.report}% of the time. Without counting the report it would have been ${E.before}%. In 2008 it was ${E.crash}%.</p>`
      + '<p>The ranges say how far the price may move, not which way. Bumpy stocks can also rise fast. Companies that failed are missing from our tests, so big falls are likely a bit more common than shown.</p></details>';
    if (h !== shown) fill(box, shown = h);
    const c = !x ? '' : earningsBlock() + economicBlock();
    if (c !== soonShown) fill(soon, soonShown = c);
  }

  return {
    /**
     * Shows the cards for this stock, or hides them with null. `fund` is null until we know.
     * @param {{ sym: string, daily: { t: string, c: number }[], price: number, shares: number | null, fund: boolean | null, money: (n: number) => string } | null} next
     */
    show(next) { x = next; paint(); if (x) loadEconomic(); if (x?.fund === false) loadReports(x.sym); },
    dispose() { disposed = true; },
  };
}
