// Watchlists for the chart page: named lists of tickers that each user keeps in
// Supabase (table public.watchlists, row level security limits rows to their owner).
// Renders a strip of tickers above the chart and drives the Watch button beside the ticker box.
import { createClient } from '@/lib/supabase/client';
import { watchQuotes } from '@/lib/live-quotes';
import { SESSION_NAMES } from '@/lib/session';

const MAX_SYMBOLS = 100;

/**
 * @param {HTMLElement} box   the strip
 * @param {HTMLButtonElement} star  the Watch toggle in the toolbar
 * @param {{ open: (s: string) => void, esc: (s: any) => string, money: (v: number, s: string) => string,
 *           name: (s: string) => string, store: { get: Function, set: Function }, on: Function,
 *           say: (text: string) => void }} ctx say shows a problem elsewhere on the page when the strip is closed
 */
export function mountWatchlists(box, star, ctx) {
  const { esc, store, on } = ctx;
  const db = createClient();
  let lists = [], sel = store.get('wl', null), current = '', canWatch = true;
  let editing = false, mode = null, msg = '', loaded = false, broken = false, quotes = {}, busy = false, disposed = false;

  const list = () => lists.find(l => l.id === sel) || null;
  const pct = v => (v >= 0 ? '+' : '') + (v * 100).toFixed(2) + '%';

  function friendly(err) {
    const code = err?.code || '';
    if (code === '23505') return 'You already have a list with that name.';
    if (code === '42P01' || code === 'PGRST205') return 'Watchlists are not set up yet: run the watchlists migration in Supabase.';
    if (/50 watchlists/.test(err?.message || '')) return 'You can keep up to 50 watchlists.';
    return 'Could not save that change. Try again.';
  }

  async function load() {
    const { data, error } = await db.from('watchlists').select('id, name, symbols').order('created_at');
    if (disposed) return;
    loaded = true;
    if (error) { broken = true; msg = friendly(error); paint(); return; }
    lists = data || [];
    if (!list()) sel = lists[0]?.id ?? null;
    store.set('wl', sel);
    paint(); refreshQuotes();
  }

  const live = watchQuotes(() => list()?.symbols ?? [], got => { Object.assign(quotes, got); paintQuotes(); });
  const refreshQuotes = () => live.refresh();
  /** Puts new prices in the rows as they stand, so a name being typed or a focused button is left alone. */
  function paintQuotes() {
    for (const li of box.querySelectorAll('li[data-s]')) {
      li.querySelectorAll('.quote').forEach(el => el.remove());
      li.querySelector('.go').insertAdjacentHTML('afterend', priceHtml(li.dataset.s));
      li.insertAdjacentHTML('beforeend', outsideHtml(li.dataset.s));
    }
  }
  function priceHtml(s) {
    const q = quotes[s], ch = q && q.prev ? q.price / q.prev - 1 : null;
    return `<span class="px quote">${q ? esc(ctx.money(q.price, s)) : '–'}</span><span class="chg quote ${ch == null ? '' : ch >= 0 ? 'up' : 'down'}">${ch == null ? '' : pct(ch)}</span>`;
  }
  function outsideHtml(s) {
    const q = quotes[s];
    return q?.ext ? `<p class="out quote">${SESSION_NAMES[q.ext.session]} ${esc(ctx.money(q.ext.price, s))} <span class="chg ${q.ext.price >= q.price ? 'up' : 'down'}">${pct(q.ext.price / q.price - 1)}</span></p>` : '';
  }

  /** Runs a database change; on failure undoes the local change and shows why. */
  async function write(undo, fn) {
    busy = true; paint();
    const { error } = await fn();
    busy = false;
    if (disposed) return false;
    if (error) { undo(); msg = friendly(error); paint(); return false; }
    msg = ''; paint(); return true;
  }

  async function create(name, symbols = []) {
    busy = true; paint();
    const { data, error } = await db.from('watchlists').insert({ name, symbols }).select('id, name, symbols').single();
    busy = false;
    if (disposed) return false;
    if (error) { msg = friendly(error); paint(); return false; }
    lists.push(data); sel = data.id; store.set('wl', sel); mode = null; msg = '';
    paint(); refreshQuotes(); return true;
  }

  async function setSymbols(l, next) {
    const prev = l.symbols; l.symbols = next;
    const ok = await write(() => { l.symbols = prev; }, () => db.from('watchlists').update({ symbols: next }).eq('id', l.id));
    if (ok) refreshQuotes();
  }

  async function toggle(sym) {
    if (!sym || busy || broken) return;
    const l = list();
    if (!l) return create('My watchlist', [sym]);
    if (l.symbols.includes(sym)) return setSymbols(l, l.symbols.filter(s => s !== sym));
    if (l.symbols.length >= MAX_SYMBOLS) { msg = `A list can hold up to ${MAX_SYMBOLS} tickers.`; paint(); return; }
    return setSymbols(l, [...l.symbols, sym]);
  }

  function paintStar() {
    const l = list(), inList = !!l && l.symbols.includes(current);
    star.hidden = broken;
    star.disabled = !loaded || busy || !canWatch || !current;
    star.setAttribute('aria-pressed', String(inList));
    star.textContent = inList ? '★ Watching' : '☆ Watch';
    star.title = !canWatch ? 'Imported files cannot be added to a watchlist'
      : inList ? `Remove ${current} from ${l.name}` : `Add ${current} to ${l ? l.name : 'a new watchlist'}`;
  }

  function paint() {
    paintStar();
    if (msg && !broken) ctx.say(msg);
    if (!loaded) { box.innerHTML = '<p class="empty">Loading your watchlists…</p>'; return; }
    if (broken) { box.innerHTML = `<p class="empty">${esc(msg)}</p>`; return; }
    const l = list();
    // Tidying the lists is rare, so its buttons show only after "Edit".
    const edit = editing || !lists.length;
    let h = '<div class="wlhead">';
    if (lists.length) h += `<select data-a="pick" aria-label="Watchlist">${lists.map(x => `<option value="${esc(x.id)}" ${x.id === sel ? 'selected' : ''}>${esc(x.name)} (${x.symbols.length})</option>`).join('')}</select>`;
    if (edit && !mode) h += `<button type="button" data-a="new" ${busy ? 'disabled' : ''}>New list</button>` + (l ? '<button type="button" data-a="rename">Rename</button><button type="button" data-a="del">Delete list</button>' : '');
    if (lists.length && !mode) h += `<button type="button" class="quiet" data-a="edit" aria-expanded="${editing}">${editing ? 'Done' : 'Edit'}</button>`;
    if (l && mode === 'delete') h += `<span class="wlask">Delete ${esc(l.name)}?</span><button type="button" data-a="delyes" class="danger" ${busy ? 'disabled' : ''}>Delete</button><button type="button" data-a="cancel">Keep it</button>`;
    h += '</div>';
    if (mode === 'new' || mode === 'rename') {
      h += `<form class="wlform" data-a="form"><input name="n" maxlength="60" required aria-label="List name" placeholder="List name" value="${mode === 'rename' && l ? esc(l.name) : ''}">`
        + `<button type="submit" ${busy ? 'disabled' : ''}>${mode === 'new' ? 'Create' : 'Save'}</button><button type="button" data-a="cancel">Cancel</button></form>`;
    }
    if (!l) {
      h += '<p class="empty">Make a list to keep the tickers you follow, or press ☆ Watch above.</p>';
    } else if (!l.symbols.length) {
      h += `<p class="empty">No tickers in ${esc(l.name)} yet. Open a ticker and press ☆ Watch to add it.</p>`;
    } else {
      h += '<ul class="wlitems">' + l.symbols.map(s => {
        return `<li data-s="${esc(s)}"${s === current ? ' class="cur"' : ''}><button type="button" class="go" data-go="${esc(s)}" ${s === current ? 'aria-current="true"' : ''}><b>${esc(s)}</b><span>${esc(ctx.name(s) === s ? '' : ctx.name(s))}</span></button>`
          + priceHtml(s)
          + (edit ? `<button type="button" class="x" data-rm="${esc(s)}" aria-label="Remove ${esc(s)}" title="Remove ${esc(s)}" ${busy ? 'disabled' : ''}>×</button>` : '')
          + outsideHtml(s) + '</li>';
      }).join('') + '</ul>';
    }
    if (msg) h += `<p class="wlmsg" role="alert">${esc(msg)}</p>`;
    const strip = box.querySelector('.wlitems'), shift = strip?.scrollLeft ?? 0, at = strip?.dataset.at;
    box.innerHTML = h;
    // Keep the strip where it was scrolled to, but bring a newly opened stock into view.
    const now = box.querySelector('.wlitems'), cur = now?.querySelector('.cur');
    if (now) { now.dataset.at = current; now.scrollLeft = shift; if (cur && at !== current) now.scrollLeft = Math.max(0, cur.offsetLeft - now.clientWidth / 2 + cur.offsetWidth / 2); }
    if (mode === 'new' || mode === 'rename') { const i = box.querySelector('input[name="n"]'); i.focus(); i.select(); }
  }

  on(star, 'click', () => toggle(current));
  on(box, 'change', e => {
    if (e.target.dataset.a !== 'pick') return;
    sel = e.target.value; store.set('wl', sel); mode = null; msg = ''; paint(); refreshQuotes();
  });
  on(box, 'click', async e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.go) return ctx.open(b.dataset.go);
    const l = list();
    if (b.dataset.rm && l) return setSymbols(l, l.symbols.filter(s => s !== b.dataset.rm));
    const a = b.dataset.a;
    if (a === 'new' || a === 'rename' || a === 'del') { mode = a === 'del' ? 'delete' : a; msg = ''; paint(); }
    else if (a === 'edit') { editing = !editing; paint(); box.querySelector('[data-a="edit"]')?.focus(); }
    else if (a === 'cancel') { mode = null; msg = ''; paint(); }
    else if (a === 'delyes' && l) {
      const at = lists.indexOf(l);
      lists.splice(at, 1); const prevSel = sel; sel = lists[0]?.id ?? null; mode = null;
      const ok = await write(() => { lists.splice(at, 0, l); sel = prevSel; }, () => db.from('watchlists').delete().eq('id', l.id));
      store.set('wl', sel); if (ok) refreshQuotes();
    }
  });
  on(box, 'submit', async e => {
    e.preventDefault(); if (busy) return;
    const name = String(new FormData(e.target).get('n') || '').trim().slice(0, 60);
    if (!name) return;
    if (mode === 'new') return create(name);
    const l = list(); if (!l) return;
    if (name === l.name) { mode = null; paint(); return; }
    const prev = l.name; l.name = name;
    const ok = await write(() => { l.name = prev; }, () => db.from('watchlists').update({ name }).eq('id', l.id));
    if (ok) { mode = null; paint(); }
  });
  on(box, 'keydown', e => { if (e.key === 'Escape' && mode) { mode = null; msg = ''; paint(); } });

  paint(); load();

  return {
    setCurrent(sym, watchable = true) {
      const changed = sym !== current || watchable !== canWatch;
      current = sym; canWatch = watchable;
      if (changed) paint();
    },
    dispose() { disposed = true; live.stop(); },
  };
}
