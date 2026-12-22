import "server-only";
import { fetchQuotes, TtlCache, type Quote } from "@/lib/yahoo";

// Latest prices, shared by everyone on this server. Pages ask every 15 seconds; however many
// ask, Yahoo gets at most one request per 20 stocks in that time. The cache is in memory, so
// on Vercel each running instance has its own.

const FRESH = 12_000; // a little under the pages' 15 seconds, so each of their checks finds a new price
const PAUSE = 60_000; // how long to leave Yahoo alone after it says we ask too often
const BATCH = 20;

const cache = new TtlCache<Quote>(FRESH, 3000);
const asking = new Map<string, Promise<void>>();
let pausedUntil = 0;

async function ask(symbols: string[]) {
  try {
    for (const q of await fetchQuotes(symbols)) cache.set(q.s, q);
  } catch (e) {
    // keep whatever is cached, even if stale: every quote says when it was made
    if (e instanceof Error && /^upstream (429|999)/.test(e.message)) pausedUntil = Date.now() + PAUSE;
  } finally {
    for (const s of symbols) asking.delete(s);
  }
}

/** Latest known quotes, in the order asked. Symbols must match TICKER_RE; those without a price are left out. */
export async function getQuotes(symbols: string[]): Promise<Quote[]> {
  if (Date.now() >= pausedUntil) {
    const missing = symbols.filter((s) => !cache.get(s) && !asking.has(s));
    for (let i = 0; i < missing.length; i += BATCH) {
      const part = missing.slice(i, i + BATCH), job = ask(part);
      for (const s of part) asking.set(s, job);
    }
    // Also waits for prices that someone else has just asked for.
    await Promise.all(new Set(symbols.flatMap((s) => (cache.get(s) ? [] : asking.get(s) ?? []))));
  }
  return symbols.map((s) => cache.get(s, true)).filter((q): q is Quote => !!q);
}
