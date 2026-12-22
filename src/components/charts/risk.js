// The "How bumpy is it?" card: a calm-to-bumpy label, the prices the stock is likely to stay
// between for three months, and its usual jump on earnings. The thinking and the test results are
// in src/lib/chart-rules/risk.js; earnings dates come from /api/earnings.
import { daysBetween } from '@/lib/chart-rules/decide';
import { earningsMove, readRisk, RIDES, RISK_TEST } from '@/lib/chart-rules/risk';
import { shareWords } from '@/lib/chart-rules/position';

const date = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
/** Estimates in round dollars, or in cents for a cheap stock: more digits would look too exact. */
const about = v => '$' + v.toLocaleString('en-US', v < 20 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 });
const pct = v => `${(v * 100).toFixed(v < 0.0995 ? 1 : 0)}%`;

/**
 * @param {HTMLElement} box
 * @param {{ esc: (s: any) => string }} ctx
 */
export function mountRisk(box, ctx) {
  const { esc } = ctx, card = box.closest('.card');
  const got = {}; // symbol -> { past, next }, null when it could not be loaded, or 'loading'
  let x = null, shown = '', disposed = false;

  async function loadReports(sym) {
    if (sym in got) return;
    got[sym] = 'loading';
    const r = await fetch('/api/earnings/' + encodeURIComponent(sym)).then(a => a.ok ? a.json() : null).catch(() => null);
    if (disposed) return;
    got[sym] = r;
    paint();
  }

  function rideBlock(r) {
    return `<p class="stance"><b>${r.ride.name}</b></p><div class="ride" aria-hidden="true">${RIDES.map((_, i) => `<i class="${i <= r.step ? 'on' : ''}"></i>`).join('')}</div>`
      + `<p class="lead1">${x.fund === false ? `About ${r.ride.odds} stocks like this fell 20% or more within six months.` : 'This is how much the price has jumped around over the past year.'}</p>`;
  }
  function rangeBlock(r) {
    const at = (x.price - r.low) / (r.high - r.low) * 100;
    return `<h3>Likely price in three months</h3><p class="span"><b>${about(r.low)}</b><span>to</span><b>${about(r.high)}</b></p>`
      + `<div class="track" aria-hidden="true"><i style="left:${at.toFixed(1)}%"></i></div><p class="d">Now ${esc(x.money(x.price))}. A range like this has been right about 8 times in 10.</p>`
      + (x.shares ? `<p>Your ${esc(shareWords(x.shares))}: ${about(r.low * x.shares)} to ${about(r.high * x.shares)}.</p>` : '');
  }
  function earningsBlock() {
    if (x.fund !== false) return '';
    const g = got[x.sym], head = '<h3>When it reports earnings</h3>';
    if (g === undefined || g === 'loading') return head + '<p class="d">Looking up past reports…</p>';
    if (!g) return head + '<p class="d">Could not load past reports right now.</p>';
    const m = earningsMove(x.daily, g.past), n = g.next ? daysBetween(today(), g.next) : null;
    const when = n == null ? '' : `<p>Next report: <b>${esc(date(g.next))}</b>${n === 0 ? ', today' : n === 1 ? ', tomorrow' : n <= 14 ? `, in ${n} days` : ''}.</p>`;
    if (!m) return head + '<p class="d">Not enough past reports to say.</p>' + when;
    return head + `<p>It usually moves about <b>${pct(m.usual)}</b>, up or down${x.shares ? `. For you, that is about ${about(m.usual * x.price * x.shares)}` : ''}.</p>` + when
      + `<p class="d">Average of its last ${m.count} reports. The biggest was ${pct(m.biggest)}.</p>`;
  }

  function paint() {
    const r = x && readRisk(x.daily, x.price);
    card.hidden = !r;
    if (!r) { box.innerHTML = shown = ''; return; }
    const T = RISK_TEST;
    const h = rideBlock(r) + rangeBlock(r) + earningsBlock()
      + `<details><summary>How we know</summary><p>We tested this on ${T.stocks} US stocks, ${T.from} to ${T.to}. The price was inside the range ${T.inside}% of the time. In the 2008 crash it was ${T.crash}%.</p>`
      + '<p>It says how far the price may move, not which way. Bumpy stocks can also rise fast. Companies that failed are missing from our test, so big falls are likely a bit more common than shown.</p></details>';
    if (h === shown) return; // nothing new, so leave what they opened alone
    const open = !!box.querySelector('details[open]'), focus = box.contains(document.activeElement);
    box.innerHTML = shown = h;
    if (open) box.querySelector('details').setAttribute('open', '');
    if (focus) box.querySelector('summary').focus({ preventScroll: true });
  }

  return {
    /**
     * Shows the card for this stock, or hides it with null. `fund` is null until we know.
     * @param {{ sym: string, daily: { t: string, c: number }[], price: number, shares: number | null, fund: boolean | null, money: (n: number) => string } | null} next
     */
    show(next) { x = next; paint(); if (x?.fund === false) loadReports(x.sym); },
    dispose() { disposed = true; },
  };
}
