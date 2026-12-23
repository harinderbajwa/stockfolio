// "My lists" beside the search box in the "answer on top" layout: a panel with the stocks they own and,
// under them, their watchlists (watchlists.js). It closes once a stock is picked.
import { watchQuotes } from '@/lib/live-quotes';

/**
 * @param {HTMLButtonElement} button
 * @param {HTMLElement} panel holds the box and the watchlists
 * @param {HTMLElement} box the stocks they own
 * @param {{ esc: (s: any) => string, on: Function, money: (v: number, s: string) => string, name: (s: string) => string,
 *   owned: () => string[], current: () => string, open: (s: string) => void }} ctx
 */
export function mountMyLists(button, panel, box, ctx) {
  const { esc, on } = ctx, quotes = {};
  const isOpen = () => !panel.hidden;
  const live = watchQuotes(() => isOpen() ? ctx.owned() : [], got => { Object.assign(quotes, got); paint(); });

  function paint() {
    if (!isOpen()) return;
    const list = ctx.owned(), at = box.contains(document.activeElement) ? document.activeElement.dataset.go : '';
    box.innerHTML = '<h2>Stocks you own</h2>' + (list.length ? '<ul class="wlitems">' + list.map(s => {
      const q = quotes[s], ch = q?.prev ? q.price / q.prev - 1 : null, cur = s === ctx.current(), name = ctx.name(s);
      return `<li${cur ? ' class="cur"' : ''}><button type="button" class="go" data-go="${esc(s)}"${cur ? ' aria-current="true"' : ''}><b>${esc(s)}</b><span>${esc(name === s ? '' : name)}</span></button>`
        + `<span class="px">${q ? esc(ctx.money(q.price, s)) : ''}</span><span class="chg ${ch == null ? '' : ch >= 0 ? 'up' : 'down'}">${ch == null ? '' : (ch >= 0 ? '+' : '') + (ch * 100).toFixed(2) + '%'}</span></li>`;
    }).join('') + '</ul>' : '<p class="empty">None yet. Open a stock and answer “Do you own it?”.</p>');
    if (at) box.querySelector(`[data-go="${CSS.escape(at)}"]`)?.focus({ preventScroll: true });
  }
  function set(open) {
    if (open === isOpen()) return;
    panel.hidden = !open; button.setAttribute('aria-expanded', String(open));
    if (open) { paint(); live.refresh(); }
  }
  on(button, 'click', () => set(!isOpen()));
  on(box, 'click', e => { const s = e.target.closest('button')?.dataset.go; if (s) { set(false); ctx.open(s); } });
  // composedPath, because a click in the panel can redraw what was clicked
  on(document, 'pointerdown', e => { const path = e.composedPath(); if (!path.includes(panel) && !path.includes(button)) set(false); });
  on(panel, 'keydown', e => { if (e.key === 'Escape' && !e.target.closest('form')) { set(false); button.focus(); } });

  return { isOpen, close: () => set(false), refresh: paint, dispose() { live.stop(); } };
}
