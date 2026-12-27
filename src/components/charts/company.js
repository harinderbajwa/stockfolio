// "Company rating": a letter from A to E for how a company's own reports compare with those of similar companies.
// It is about the company and never changes what we say about the price.
// The wording is in src/lib/chart-rules/company.js, the data comes from /api/company.
import { companyWarnings, COMPANY_TEST, FACTORS, factorWord, groupParts, groupProof, groupWords, LETTERS, RATIOS, readCompany, whyNone } from '@/lib/chart-rules/company';

const date = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

/**
 * @param {HTMLElement} place holds the element for the card; it is hidden while there is nothing to show
 * @param {{ esc: (s: any) => string, on: Function, depth: () => number, setDepth: (n: number) => void, depthBar: (detail: string) => string, onRead: (V: any, r: any) => void }} ctx onRead gets the letter and its words, or null, and the answer itself: undefined while it loads, 'failed' when it did not
 */
export function mountCompany(place, ctx) {
  const { esc, on } = ctx, box = place.querySelector('[data-el]');
  const got = {}; // symbol -> the answer of /api/company, 'loading' or 'failed'
  let x = null, shown = '', disposed = false;

  async function load(sym) {
    if (sym in got && got[sym] !== 'failed') return;
    got[sym] = 'loading';
    const r = await fetch('/api/company/' + encodeURIComponent(sym)).then(a => a.ok ? a.json() : 'failed').catch(() => 'failed');
    if (disposed) return;
    got[sym] = r;
    paint();
  }

  // What its managers bought is read when somebody looks: the first time it takes a few seconds.
  const bought = {}; // symbol -> the answer of /api/insiders, 'loading' or 'failed'
  let seen = false;
  const watch = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) loadBought(); });
  watch.observe(place);
  async function loadBought() {
    const sym = x?.sym, r = sym && got[sym];
    if (!r || typeof r !== 'object' || sym in bought && bought[sym] !== 'failed') return;
    bought[sym] = 'loading';
    const b = await fetch('/api/insiders/' + encodeURIComponent(sym)).then(a => a.ok ? a.json() : 'failed').catch(() => 'failed');
    if (disposed) return;
    bought[sym] = b;
    paint();
  }
  function managers() {
    const b = bought[x.sym];
    if (b === null) return '';
    const [big, text] = b === 'failed' ? ['Not loaded', 'The reports could not be read just now.'] : !b || b === 'loading' ? ['Reading the reports…', ''] : [b.big, b.text];
    return `<div class="know managers"><h3>Did its managers buy shares?</h3><p class="stance"><b>${esc(big)}</b></p><p>${esc(text)}${b?.url ? ` <a href="${esc(b.url)}" target="_blank" rel="noreferrer">Their reports at the SEC</a>` : ''}</p></div>`;
  }

  const badge = (V, small = '') => `<span class="grade ${V.tone} ${small}" aria-hidden="true">${V.letter}</span>`;
  const scale = V => `<p class="scale" aria-hidden="true">${[...LETTERS].reverse().map(l => `<i class="${l === V.letter ? 'on' : ''}">${l}</i>`).join('')}</p>`;

  const bar = s => `<div class="bar5${s == null ? ' none' : ''}" aria-hidden="true">${s == null ? '' : `<i style="width:${Math.max(2, s)}%" class="${s >= 65 ? 'up' : s > 35 ? '' : 'down'}"></i>`}</div>`;
  /** What to say when a report came out after our monthly run, or null. */
  const newer = what => x.newer ? `A newer report came out on ${date(x.newer.filed)}. This ${what} is from the one before, because we work them all out together about once a month.` : null;
  function factorBars(r) {
    return `<ul class="factors">${r.factors.map(f => {
      const [name, asks] = FACTORS[f.name], s = f.score;
      const known = f.ratios.filter(q => q.place != null), far = [...known].sort((a, b) => Math.abs(b.place - 50) - Math.abs(a.place - 50)).slice(0, 2);
      return `<li><div class="top"><b>${name}</b><span>${factorWord(f.name, s)}</span></div>`
        + bar(s)
        + `<p>${asks}.</p>${far.length ? `<dl>${far.map(q => `<dt>${esc(RATIOS[q.name][0])}</dt><dd>${q.value == null ? '' : `${esc(RATIOS[q.name][1](q.value))}, `}better than ${Math.min(99, q.place)} in 100</dd>`).join('')}</dl>` : ''}</li>`;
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
      + `<p class="d apart">From its report filed ${date(r.filed)}. This is about the company, not about where its price is going, and it does not say how safe the company is.</p>`
      + `<details><summary>How we know</summary>${groupProof(r).map(t => `<p>${esc(t)}</p>`).join('')}</details>`;
    if (!V.letter) return `<p class="stance"><b>${esc(V.title)}</b></p><p class="lead1">${esc(V.text)}</p>`;
    const deep = ctx.depth() === 2, W = companyWarnings(r);
    const old = newer('letter') ?? V.old;
    return `<div class="gradebox">${badge(V)}<div><p class="stance ${V.tone}"><b><span class="sr-only">${V.letter}: </span>${V.title}</b></p>${scale(V)}<p>${esc(V.text)}</p></div></div>`
      + (old ? `<p class="warnline">${esc(old)}</p>` : '')
      + `<div class="five">${factorBars(r)}</div>`
      + (W.length ? `<div class="know"><h3>Good to know</h3><ul>${W.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>` : '')
      + (deep ? `<div class="all">${details(r)}</div>` : '')
      + `<p class="d apart">From its report filed ${date(r.filed)}, at the share price of ${date(r.asOf)}. The letter is about the company, not about where its price is going.</p>`
      + proof()
      + ctx.depthBar('Show all comparisons');
  }

  function paint() {
    const r = x && got[x.sym], ready = x && r !== undefined && r !== 'loading' && r !== 'failed';
    // A fund has no reports of its own. Until we know that it is a company, a stock we do not follow says nothing.
    const none = !x || x.fund === true || ready && !r && x.fund !== false;
    const h = none ? '' : r === 'failed' ? '<p class="empty">Could not load the company rating right now.</p>' : !ready ? '<p class="empty">Looking up the company…</p>' : card(r) + (r ? managers() : '');
    place.hidden = !h;
    if (h !== shown) {
      const open = !!box.querySelector('details[open]');
      box.innerHTML = shown = h;
      if (open) box.querySelector('details')?.setAttribute('open', '');
    }
    if (seen) loadBought();
    ctx.onRead(!none && ready ? readCompany(r, today()) : null, none ? null : ready || r === 'failed' ? r : undefined);
  }
  on(place, 'click', e => {
    const b = e.target.closest('button[data-depth]'); if (!b) return;
    ctx.setDepth(+b.dataset.depth);
    paint();
    place.querySelector('button[data-depth]')?.focus({ preventScroll: true });
  });

  return {
    /**
     * Shows the company behind this stock, or hides everything with null. `fund` is null until we know.
     * @param {{ sym: string, fund: boolean | null, newer?: { filed: string } | null } | null} next newer is a report that came out after the letter
     */
    show(next) { x = next; paint(); if (x && x.fund !== true) load(x.sym); },
    dispose() { disposed = true; watch.disconnect(); },
  };
}
