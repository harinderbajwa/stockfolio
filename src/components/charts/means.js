// "What this means for you": every line the page says about a stock, each with a button that opens why.
// The words come from src/lib/chart-rules/means.js, or with our advice in them from src/lib/advice/means.js. Also fills in the company's own numbers next to the
// key numbers. chart-engine.js loads the data and says when to paint.
import { figureRows, newerNote, NOT_USED } from '@/lib/chart-rules/means';

/**
 * @param {HTMLElement} box
 * @param {HTMLElement} figures holds the company numbers, with its heading in the element around it
 * @param {{ esc: (s: any) => string, on: Function, read: (x: any) => { sum: string, lines: any[] }, onRead: (n: number) => void }} ctx read makes the lines, and
 *   onRead gets how many there are
 */
export function mountMeans(box, figures, ctx) {
  const { esc, on } = ctx, card = box.closest('[data-gate], .sec'), around = figures.parentElement;
  let x = null, open = new Set(), shown = '', figs = '', all = [];

  const link = l => `<a href="${esc(l.url)}"${l.url.startsWith('/') ? '' : ' target="_blank" rel="noopener noreferrer"'}>${esc(l.name)}</a>`;
  function line(s) {
    const on = open.has(s.id);
    return `<li><div class="says"><div><h3>${esc(s.head)}</h3><p>${esc(s.text)}</p></div>`
      + `<div class="how"><span class="${s.tag.ok ? 'yes' : 'no'}">${esc(s.tag.word)}</span><button type="button" data-why="${s.id}" aria-expanded="${on}" aria-label="Why we say this: ${esc(s.head)}">${on ? 'Close' : 'Why we say this'}</button></div></div>`
      + (on ? `<div class="reason"><div><h4>The numbers we used</h4><dl>${s.used.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></div>`
        + `<div><p><b>Our rule.</b> ${esc(s.rule)}</p><p><b>Does it hold up?</b> ${esc(s.test)}</p><p><b>What we don’t know.</b> ${esc(s.gap)}</p>${s.links.length ? `<p><b>See for yourself</b></p><ul class="links">${s.links.map(l => `<li>${link(l)}</li>`).join('')}</ul>` : ''}</div></div>` : '') + '</li>';
  }
  function paint() {
    card.hidden = !x;
    const rows = x?.info?.figures ? figureRows(x.info.figures, x.now) : [], f = rows.length > 1 ? `<div class="figs">${rows.map(([name, v, note]) => `<div class="fig"><span>${esc(name)}</span><b>${esc(v)}</b><small>${esc(note)}</small></div>`).join('')}</div>`
      + `<p class="d">From its reports to the SEC up to ${esc(new Date(x.info.figures.end + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }))}, at the price now.${x.info.newer ? ` ${esc(newerNote(x.info.newer))}` : ''}</p>` : '';
    around.hidden = !f;
    if (f !== figs) figures.innerHTML = figs = f;
    if (!x) { box.innerHTML = shown = ''; all = []; return; }
    const M = ctx.read(x), every = M.lines.every(l => open.has(l.id));
    all = M.lines.map(l => l.id);
    const h = `<div class="lead"><div><p class="stance ${x.tone}"><b>${esc(x.title)}</b></p>${M.sum ? `<p>${esc(M.sum)}</p>` : ''}</div><button type="button" data-every aria-pressed="${every}">${every ? 'Close all reasons' : 'Open all reasons'}</button></div>`
      + `<ol>${M.lines.map(line).join('')}</ol>`
      + (x.info === undefined ? '<p class="d" role="status">Looking up its industry, news and company numbers…</p>' : x.info === null ? '<p class="d">Could not load its industry, news and company numbers right now. Reload the page to try again.</p>' : '')
      + `<p class="unused"><b>Not used here.</b> ${esc(NOT_USED)} We don’t have these yet.</p>`;
    ctx.onRead(all.length);
    if (h === shown) return; // nothing new, so leave focus and selected text alone
    const at = box.contains(document.activeElement) ? document.activeElement : null, why = at?.dataset.why, whole = at && 'every' in at.dataset;
    box.innerHTML = shown = h;
    if (whole) box.querySelector('[data-every]').focus({ preventScroll: true });
    else if (why) box.querySelector(`[data-why="${why}"]`)?.focus({ preventScroll: true });
  }
  on(box, 'click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('every' in b.dataset) open = all.every(id => open.has(id)) ? new Set() : new Set(all);
    else if (!open.delete(b.dataset.why)) open.add(b.dataset.why);
    paint();
  });

  return {
    /** Shows this stock, or hides everything with null. `x.info` is undefined while it loads and null when it failed. */
    show(next) { if (next?.sym !== x?.sym) open = new Set(); x = next; paint(); },
  };
}
