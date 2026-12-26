// "Company rating": a letter from A to E for how a company's own reports compare with those of similar companies.
// It stands apart from the trade signal and never changes it. How much room it gets depends on the holding time:
// closed for a day, one line under the signal for weeks, below the signal for months, and first for longer.
// The wording is in src/lib/chart-rules/company.js, the data comes from /api/company.
import { companyWarnings, COMPANY_TEST, FACTORS, factorWord, groupParts, groupProof, groupWords, LETTERS, RATIOS, readCompany, whyNone } from '@/lib/chart-rules/company';

const date = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

/**
 * @param {{ first: HTMLElement | null, below: HTMLElement, line: HTMLElement | null }} places the two places for the card, and the line under the signal.
 *   Without `first` the card has a tab of its own, where it is always open
 * @param {{ esc: (s: any) => string, on: Function, depth: () => number, setDepth: (n: number) => void, depthBar: (more: string, detail: string) => string, onRead: (V: any, r: any) => void, plain?: boolean }} ctx plain: there is no trade signal on the page; onRead gets the letter and its words, or null, and the answer itself: undefined while it loads, 'failed' when it did not
 */
export function mountCompany({ first, below, line }, ctx) {
  const { esc, on } = ctx, apart = ctx.plain ? '' : ' It does not change the trade signal.';
  const got = {}; // symbol -> the answer of /api/company, 'loading' or 'failed'
  let x = null, opened = false, disposed = false;

  async function load(sym) {
    if (sym in got && got[sym] !== 'failed') return;
    got[sym] = 'loading';
    const r = await fetch('/api/company/' + encodeURIComponent(sym)).then(a => a.ok ? a.json() : 'failed').catch(() => 'failed');
    if (disposed) return;
    got[sym] = r;
    paint();
  }

  const badge = (V, small = '') => `<span class="grade ${V.tone} ${small}" aria-hidden="true">${V.letter}</span>`;
  const scale = V => `<p class="scale" aria-hidden="true">${[...LETTERS].reverse().map(l => `<i class="${l === V.letter ? 'on' : ''}">${l}</i>`).join('')}</p>`;

  const bar = s => `<div class="bar5${s == null ? ' none' : ''}" aria-hidden="true">${s == null ? '' : `<i style="width:${Math.max(2, s)}%" class="${s >= 65 ? 'up' : s > 35 ? '' : 'down'}"></i>`}</div>`;
  /** What to say when a report came out after our monthly run, or null. */
  const newer = what => x.newer ? `A newer report came out on ${date(x.newer.filed)}. This ${what} is from the one before, because we work them all out together about once a month.` : null;
  function factorBars(r, reasons) {
    return `<ul class="factors">${r.factors.map(f => {
      const [name, asks] = FACTORS[f.name], s = f.score;
      const known = f.ratios.filter(q => q.place != null), far = [...known].sort((a, b) => Math.abs(b.place - 50) - Math.abs(a.place - 50)).slice(0, 2);
      return `<li><div class="top"><b>${name}</b><span>${factorWord(f.name, s)}</span></div>`
        + bar(s)
        + (reasons ? `<p>${asks}.</p>${far.length ? `<dl>${far.map(q => `<dt>${esc(RATIOS[q.name][0])}</dt><dd>${q.value == null ? '' : `${esc(RATIOS[q.name][1](q.value))}, `}better than ${Math.min(99, q.place)} in 100</dd>`).join('')}</dl>` : ''}` : '') + '</li>';
    }).join('')}</ul>`;
  }
  function details(r) {
    const rows = r.factors.map(f => `<tbody><tr><th colspan="4" scope="colgroup">${FACTORS[f.name][0]}<small>${esc(f.name)}, average place ${f.score ?? 'unknown'}</small></th></tr>${f.ratios.map(q => {
      const [name, write] = RATIOS[q.name];
      return `<tr><th scope="row">${esc(name)}<small>${esc(q.name)}</small></th>` + (q.place == null ? `<td colspan="3">${esc(whyNone(q.why))}</td>`
        : `<td>${write ? esc(write(q.value)) : ''}</td><td><b>${q.place}</b></td><td>${esc(groupWords(q.group))} <small>${q.companies} with this figure</small></td>`) + '</tr>';
    }).join('')}</tbody>`).join('');
    const others = r.other_methods, same = others[0] === others[1];
    return `<h3>All comparisons</h3><div class="wide"><table><thead><tr><th scope="col">Figure</th><th scope="col">Value</th><th scope="col">Place, 0 to 100</th><th scope="col">Compared with</th></tr></thead>${rows}</table></div>`
      + `<p class="d">A place of 80 means better than about 80 in 100 comparable companies. Figures that use the share price show only their place.</p>`
      + `<ul class="sig"><li>Data coverage: ${r.coverage}% of the figures we look for.</li><li>Score: ${r.score}. This is the weighted average of the five places. It is not a percentage of anything.</li>`
      + `<li>Other fair ways to work it out gave ${same ? `the letter ${others[0]} too` : `letters from ${others[1]} to ${others[0]}`}.</li>${r.before ? `<li>The letter a year earlier, worked out the same way: ${r.before}.</li>` : ''}`
      + `<li>Model: Historical Fundamentals ${esc(r.model)}. <a href="https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&amp;CIK=${encodeURIComponent(r.cik)}&amp;type=10-&amp;dateb=&amp;owner=include&amp;count=40" target="_blank" rel="noreferrer">The company’s reports at the SEC</a></li></ul>`;
  }
  const proof = () => { const T = COMPANY_TEST; return '<details><summary>How we know</summary>'
    + `<p>We worked out this letter for past years, ${T.from} to ${T.to}, with only the reports known at the time. Companies that later failed are included. Of the E companies, ${Math.round(T.failedE[0])} to ${Math.round(T.failedE[1])} in 100 went bankrupt or came to owe more than they own within two years. Of the A companies it was about 2 in 100. Companies with better letters also went on to earn more from what they own.</p>`
    + '<p><b>Not shown:</b> that better letters lead to better share prices. We could not test that, and we could not test the price tag part, because we have no prices for companies that left the market.</p></details>'; };

  function card(r) {
    const V = readCompany(r, today());
    if (V.group) return `<p class="stance ${V.tone}"><b>${esc(V.title)}</b></p><p class="lead1">${esc(V.text)}</p>` + (x.newer || V.old ? `<p class="warnline">${esc(newer('comparison') ?? V.old)}</p>` : '')
      + `<div class="five"><ul class="factors">${groupParts(r).map(([name, p, word]) => `<li><div class="top"><b>${esc(name)}</b><span>${esc(word)}</span></div>${bar(p)}</li>`).join('')}</ul></div>`
      + `<p class="d apart">From its report filed ${date(r.filed)}. This is about the company, not about where its price is going, and it does not say how safe the company is.${apart}</p>`
      + `<details><summary>How we know</summary>${groupProof(r).map(t => `<p>${esc(t)}</p>`).join('')}</details>`;
    if (!V.letter) return `<p class="stance"><b>${esc(V.title)}</b></p><p class="lead1">${esc(V.text)}</p>`;
    const d = ctx.depth(), W = companyWarnings(r), shown = d ? W : W.slice(0, 3);
    const old = newer('letter') ?? V.old;
    return `<div class="gradebox">${badge(V)}<div><p class="stance ${V.tone}"><b><span class="sr-only">${V.letter}: </span>${V.title}</b></p>${scale(V)}<p>${esc(V.text)}</p></div></div>`
      + (old ? `<p class="warnline">${esc(old)}</p>` : '')
      + `<div class="five">${factorBars(r, d > 0)}</div>`
      + (shown.length ? `<div class="know"><h3>Good to know</h3><ul>${shown.map(w => `<li>${esc(w)}</li>`).join('')}</ul>${W.length > shown.length ? `<p class="d">and ${W.length - shown.length} more under “Why this letter?”</p>` : ''}</div>` : '')
      + (d === 2 ? `<div class="all">${details(r)}</div>` : '')
      + `<p class="d apart">From its report filed ${date(r.filed)}, at the share price of ${date(r.asOf)}. The letter is about the company, not about where its price is going.${apart}</p>`
      + (d ? proof() : '')
      + ctx.depthBar('Why this letter?', 'Show all comparisons');
  }

  function fill(place, h) {
    const box = place.querySelector('[data-el]'), sec = place;
    sec.hidden = !h;
    if (box.shown === h) return;
    const open = !!box.querySelector('details[open]');
    box.innerHTML = box.shown = h;
    if (open) box.querySelector('details')?.setAttribute('open', '');
  }
  function paint() {
    const r = x && got[x.sym], ready = x && r !== undefined && r !== 'loading' && r !== 'failed';
    // A fund has no reports of its own. Until we know that it is a company, a stock we do not follow says nothing.
    const none = !x || x.fund === true || ready && !r && x.fund !== false;
    let h = '';
    if (!none) {
      const small = first && (x.role === 'day' || x.role === 'short');
      h = r === 'failed' ? '<p class="empty">Could not load the company rating right now.</p>' : !ready ? '<p class="empty">Looking up the company…</p>'
        : small && !opened ? '<button type="button" data-open aria-expanded="false">About the company</button>'
        : card(r) + (small ? '<p class="depth"><button type="button" class="quiet" data-close aria-expanded="true">Close</button></p>' : '');
    }
    const top = first && x?.role === 'long';
    if (first) fill(first, top ? h : '');
    fill(below, top ? '' : h);
    ctx.onRead(!none && ready ? readCompany(r, today()) : null, none ? null : ready || r === 'failed' ? r : undefined);
    if (!line) return;

    const V = !none && ready && x.role !== 'day' ? readCompany(r, today()) : null;
    line.hidden = !V?.letter;
    const l = V?.letter ? `${badge(V, 'small')}<span>Company rating: <b>${V.letter}</b>, ${V.title.toLowerCase()}. <button type="button" class="quiet" data-see>See why</button></span>` : '';
    if (line.shown !== l) line.innerHTML = line.shown = l;
  }

  for (const place of [first, below].filter(Boolean)) on(place, 'click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('open' in b.dataset || 'close' in b.dataset) opened = 'open' in b.dataset;
    else if (b.dataset.depth) ctx.setDepth(+b.dataset.depth);
    else return;
    paint();
    place.querySelector('button[data-depth], button[data-open]')?.focus({ preventScroll: true });
  });
  if (line) on(line, 'click', e => {
    if (!e.target.closest('[data-see]')) return;
    opened = true; paint();
    const place = first.hidden ? below : first;
    place.scrollIntoView({ block: 'start' });
    place.querySelector('button')?.focus({ preventScroll: true });
  });

  return {
    /**
     * Shows the company behind this stock, or hides everything with null. `fund` is null until we know.
     * @param {{ sym: string, role: string, fund: boolean | null, newer?: { filed: string } | null } | null} next newer is a report that came out after the letter
     */
    show(next) { if (next?.sym !== x?.sym) opened = false; x = next; paint(); if (x && x.fund !== true) load(x.sym); },
    dispose() { disposed = true; },
  };
}
