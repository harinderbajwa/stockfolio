// The tabs of the "answer on top" layout of /charts. Each tab shows its answer under its name, and its
// panel opens in place of the chart. A panel can hold a [data-gate] element: while that is hidden, there
// is nothing to show for this stock, so the tab goes away too.

const ALL = [['chart', 'Chart'], ['means', 'What it means'], ['decide', 'Help me decide'], ['why', 'Why this answer'], ['company', 'Company'], ['bumpy', 'How bumpy'],
  ['coming', 'Coming up'], ['health', 'Chart health'], ['numbers', 'Past and numbers'], ['yours', 'Yours']];

/**
 * @param {HTMLElement} bar the tab list
 * @param {HTMLElement} root holds a [data-panel] for each tab
 * @param {{ on: Function, names?: Record<string, string>, onOpen: (id: string) => void }} ctx names replaces some of the names; onOpen runs when another panel comes into view
 */
export function mountTabs(bar, root, { on, names = {}, onOpen }) {
  const TABS = ALL.filter(([id]) => root.querySelector(`[data-panel="${id}"]`)).map(([id, name]) => [id, names[id] ?? name]); // a layout can leave some out
  const panel = Object.fromEntries(TABS.map(([id]) => [id, root.querySelector(`[data-panel="${id}"]`)]));
  const gate = Object.fromEntries(TABS.map(([id]) => [id, panel[id].querySelector('[data-gate]')]));
  bar.innerHTML = TABS.map(([id, name]) => `<button type="button" role="tab" id="sf-tab-${id}" aria-controls="sf-panel-${id}" data-tab="${id}"><span>${name}</span><b></b></button>`).join('');
  const button = Object.fromEntries([...bar.children].map(b => [b.dataset.tab, b]));
  for (const [id] of TABS) { panel[id].id = 'sf-panel-' + id; panel[id].setAttribute('role', 'tabpanel'); panel[id].setAttribute('aria-labelledby', 'sf-tab-' + id); }
  let want = 'chart', now = ''; // want: the tab they asked for, which can wait for its panel to have something in it

  function sync() {
    const next = gate[want]?.hidden ? 'chart' : want;
    for (const [id] of TABS) {
      button[id].hidden = !!gate[id]?.hidden;
      button[id].setAttribute('aria-selected', String(id === next));
      button[id].tabIndex = id === next ? 0 : -1;
      panel[id].hidden = id !== next;
    }
    if (next === now) return;
    now = next;
    onOpen(now);
  }
  /** Keeps the open tab in sight, sideways and, when the panel would be off the screen, up and down. */
  function reveal() {
    const b = button[now], left = b.offsetLeft - bar.offsetLeft, top = bar.getBoundingClientRect().top;
    if (left < bar.scrollLeft || left + b.offsetWidth > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = left - 24;
    if (top < 0 || top > innerHeight * 0.55) bar.scrollIntoView({ block: 'start' });
  }
  function open(id) { if (!button[id]) return; want = id; sync(); if (now === id) reveal(); }

  on(bar, 'click', e => { const id = e.target.closest('button')?.dataset.tab; if (id) open(id); });
  on(bar, 'keydown', e => {
    const list = [...bar.children].filter(b => !b.hidden), i = list.findIndex(b => b.dataset.tab === now);
    const to = { ArrowRight: (i + 1) % list.length, ArrowLeft: (i + list.length - 1) % list.length, Home: 0, End: list.length - 1 }[e.key];
    if (to == null) return;
    e.preventDefault(); open(list[to].dataset.tab); list[to].focus({ preventScroll: true });
  });
  const watch = new MutationObserver(sync);
  Object.values(gate).forEach(g => g && watch.observe(g, { attributes: true, attributeFilter: ['hidden'] }));

  return {
    /** Shows the first panel. Apart from mounting, so that onOpen can use the tabs. */
    start: sync,
    open,
    current: () => now,
    /** The answer under a tab's name. tone is 'up', 'down', 'wait' or ''. */
    say(id, text, tone = '') {
      const b = button[id]?.lastElementChild; if (!b) return;
      if (b.textContent !== text) b.textContent = text;
      if (b.className !== tone) b.className = tone;
    },
    /** For someone who holds for six months or more the company comes first. */
    companyFirst(first) {
      const before = first ? button.means : button.bumpy;
      if (button.company.nextElementSibling !== before) bar.insertBefore(button.company, before);
    },
    dispose() { watch.disconnect(); },
  };
}
