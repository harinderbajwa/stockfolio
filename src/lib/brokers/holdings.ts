// Turns what a broker reports into rows for public.broker_holdings. Pure, so it is easy to test.

export type ImportedAccount = { id: string; name: string };
export type ImportedHolding = { account: string; symbol: string; shares: number; paid: number | null };
export type Import = { accounts: ImportedAccount[]; holdings: ImportedHolding[] };

const MAX_ACCOUNTS = 50;
const MAX_HOLDINGS = 2000;

/** Brokers write share classes as BRK.B or BRK/B; the charts use Yahoo's BRK-B. Null when it is not a ticker. */
export function cleanSymbol(raw: unknown): string | null {
  const s = String(raw ?? "").trim().toUpperCase().replace(/[./ ]/g, "-");
  return /^[A-Z][A-Z0-9-]{0,15}$/.test(s) ? s : null;
}

/** An account's label, with anything that looks like an account number taken out. */
export function cleanName(raw: unknown): string {
  const s = String(raw ?? "")
    .replace(/[\w*•-]*\d{4,}[\w*•-]*/g, "")
    .replace(/\(\s*\)|\s+/g, " ")
    .trim()
    .slice(0, 60);
  return s || "Robinhood account";
}

/** A number inside the limits the database accepts, or null. */
export function amount(v: unknown, max: number): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n < max ? n : null;
}

/**
 * Checks an update sent by the helper. Null when it is not a well-formed update, so a broken
 * message can never be mistaken for "owns nothing".
 */
export function parseImport(body: unknown): Import | null {
  const b = body as { accounts?: unknown; holdings?: unknown } | null;
  if (!b || !Array.isArray(b.accounts) || !Array.isArray(b.holdings)) return null;
  if (!b.accounts.length || b.accounts.length > MAX_ACCOUNTS || b.holdings.length > MAX_HOLDINGS) return null;
  const accounts: ImportedAccount[] = [];
  for (const a of b.accounts) {
    // The helper sends a scrambled id. Anything else could be an account number, so refuse it.
    if (typeof a?.id !== "string" || !/^[a-f0-9]{32}$/.test(a.id)) return null;
    accounts.push({ id: a.id, name: cleanName(a.name) });
  }
  const known = new Set(accounts.map((a) => a.id));
  if (known.size !== accounts.length) return null;
  const holdings: ImportedHolding[] = [];
  for (const h of b.holdings) {
    if (!known.has(h?.account)) return null;
    const symbol = cleanSymbol(h.symbol), shares = amount(h.shares, 1e9);
    if (symbol && shares) holdings.push({ account: h.account, symbol, shares, paid: amount(h.paid, 1e7) });
  }
  return { accounts, holdings };
}

export const EVERY = { hourly: "Every hour", daily: "Once a day", manual: "Only when I ask" } as const;
export type Every = keyof typeof EVERY;

/** Cookie that shows a member coming back from Schwab started here. */
export const SCHWAB_STATE = "schwab_state";

/** Whether a connection's holdings are due for an update. */
export function isStale(c: { every: string; last_sync_at: string | null }, now = Date.now()): boolean {
  if (c.every === "manual") return false;
  if (!c.last_sync_at) return true;
  // A little under a day, so a job that runs at the same time each day never skips one.
  return now - Date.parse(c.last_sync_at) > (c.every === "hourly" ? 1 : 20) * 3600_000;
}
