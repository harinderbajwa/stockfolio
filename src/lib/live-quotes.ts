// Keeps the prices on a page current. Everything on the page that shows prices shares one
// timer and one request: every 15 seconds while the market is open, every minute otherwise,
// and not at all while the tab is in the background.
import type { Quote } from "@/lib/yahoo";

export type { Quote };
type Quotes = Record<string, Quote>;
type Watcher = { symbols: () => string[]; show: (quotes: Quotes) => void };

const OPEN = 15_000, CLOSED = 60_000;
const MOST = 100; // symbols /api/quotes takes at a time

const watchers = new Set<Watcher>();
let timer: ReturnType<typeof setTimeout> | undefined;
let marketOpen = false;

async function fetchAll(symbols: string[]): Promise<Quotes> {
  const out: Quotes = {};
  for (let i = 0; i < symbols.length; i += MOST) {
    try {
      const r = await fetch(`/api/quotes?s=${symbols.slice(i, i + MOST).map(encodeURIComponent).join(",")}`);
      if (r.ok) for (const q of (await r.json()) as Quote[]) out[q.s] = q;
    } catch { /* those stocks keep the price they had */ }
  }
  return out;
}

async function update(some: Iterable<Watcher>) {
  const asked = [...some].map((w) => ({ w, symbols: w.symbols() }));
  const symbols = [...new Set(asked.flatMap((a) => a.symbols))];
  if (!symbols.length) return;
  const quotes = await fetchAll(symbols);
  // Nothing back means something is wrong, so slow down until it works again.
  marketOpen = Object.values(quotes).some((q) => q.open);
  for (const { w } of asked) if (watchers.has(w)) w.show(quotes);
}

function schedule() {
  clearTimeout(timer);
  if (watchers.size && !document.hidden) timer = setTimeout(tick, marketOpen ? OPEN : CLOSED);
}
async function tick() {
  clearTimeout(timer);
  await update(watchers);
  schedule();
}
const onVisible = () => { if (document.hidden) clearTimeout(timer); else tick(); };

/**
 * Shows prices now and keeps them current until stopped.
 * @param symbols read before each update, so it can change
 * @param show gets the quotes that came back, which can include stocks others on the page asked for
 */
export function watchQuotes(symbols: () => string[], show: (quotes: Quotes) => void) {
  const w: Watcher = { symbols, show };
  if (!watchers.size) document.addEventListener("visibilitychange", onVisible);
  watchers.add(w);
  /** Asks right away, for when the symbols have changed. */
  const refresh = async () => { await update([w]); schedule(); };
  refresh();
  return {
    refresh,
    stop() {
      watchers.delete(w);
      if (watchers.size) return;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    },
  };
}
