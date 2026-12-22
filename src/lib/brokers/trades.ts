// A member's trades: reading them from Robinhood's account activity report, and working out
// from them what is owned today. Pure, and used by both the browser and the server: the
// report is read in the browser, so everything else in it (bank transfers, dividends,
// options) never leaves the member's computer.

import { cleanSymbol } from "./holdings";

export type Kind = "buy" | "sell" | "split" | "in" | "out" | "other";
/** `shares` is the change: negative for sells, shares going out and reverse splits. */
export type Trade = { date: string; symbol: string; kind: Kind; shares: number; price: number | null };

export type Report = {
  trades: Trade[];
  /** First and last day with any activity, not only trades. */
  from: string;
  to: string;
  /** Rows that are not about shares, such as dividends, bank transfers and options. */
  skipped: number;
};

export const MAX_TRADES = 10_000;

/** The accounts Robinhood makes separate reports for. */
export const ACCOUNTS: Record<string, string> = {
  individual: "Individual",
  joint: "Joint",
  roth: "Roth IRA",
  traditional: "Traditional IRA",
};

/** Splits CSV text into rows. Quoted values can hold commas, quotes ("") and line breaks. */
export function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const endCell = () => { row.push(cell.trim()); cell = ""; };
  const endRow = () => { endCell(); if (row.some(Boolean)) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += c; i++; }
      else quoted = false;
    } else if (c === '"' && !cell.trim()) { cell = ""; quoted = true; }
    else if (c === ",") endCell();
    else if (c === "\n") endRow();
    else if (c !== "\r") cell += c;
  }
  endRow();
  return rows;
}

function day(s: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s) ?? null;
  const [y, mo, d] = m ? [m[3], m[1], m[2]] : (/^(\d{4})-(\d{2})-(\d{2})$/.exec(s)?.slice(1) ?? []);
  if (!y) return null;
  const iso = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const t = Date.parse(`${iso}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === iso ? iso : null;
}

/** "$1,234.50", "($20.00)" or "-3" as a size, without its sign. */
function size(s: string): number | null {
  const n = Math.abs(Number(s.replace(/[$,()\s]/g, "")));
  return s && Number.isFinite(n) && n > 0 ? n : null;
}

/** Options: contracts, not shares. Shares bought or sold through one appear as their own Buy or Sell row. */
const NOT_SHARES = new Set(["BTO", "STO", "BTC", "STC", "OEXP", "OASGN", "OEXER", "OEXCS", "OCA"]);
/** Shares that arrive or leave without a trade: gifts, transfers between brokers, mergers, exchanges, spin-offs. */
const MOVES = new Set(["REC", "ACATI", "ACATO", "MRGS", "SXCH", "SOFF"]);

/** Reads Robinhood's account activity report. Throws an Error with a message for the member. */
export function parseReport(text: string): Report {
  const rows = csvRows(text.replace(/^\uFEFF/, ""));
  const head = (rows[0] ?? []).map((h) => h.toLowerCase());
  const [iDay, iSym, iCode, iQty, iPrice, iAmount] =
    ["activity date", "instrument", "trans code", "quantity", "price", "amount"].map((n) => head.indexOf(n));
  if ([iDay, iSym, iCode, iQty].some((i) => i < 0)) {
    throw new Error("This does not look like Robinhood's account activity report. Choose the CSV file from Reports and statements, Reports.");
  }

  const out: Report = { trades: [], from: "", to: "", skipped: 0 };
  const reverse = new Map<string, number>(); // net change by day and stock
  for (const r of rows.slice(1)) {
    const date = day(r[iDay] ?? "");
    if (!date) continue; // the note at the end of the file
    if (!out.from || date < out.from) out.from = date;
    if (!out.to || date > out.to) out.to = date;

    const code = (r[iCode] ?? "").toUpperCase(), rawQty = r[iQty] ?? "";
    if (NOT_SHARES.has(code) || !r[iSym] || !rawQty) { out.skipped++; continue; }
    // An S after the number marks shares taken out of the account.
    const leaving = /s$/i.test(rawQty) || code === "ACATO";
    const symbol = cleanSymbol(r[iSym]), shares = size(rawQty.replace(/s$/i, ""));
    const add = (kind: Kind, change: number, price: number | null = null) => out.trades.push({ date, symbol: symbol!, kind, shares: change, price });
    if (!symbol || !shares || shares >= 1e9) out.skipped++;
    else if (code === "BUY" || code === "SELL") {
      const total = size(r[iAmount] ?? "");
      const price = size(r[iPrice] ?? "") ?? (total ? total / shares : null);
      add(code === "BUY" ? "buy" : "sell", code === "BUY" ? shares : -shares, price && price < 1e7 ? price : null);
    } else if (code === "SPL" || code === "SPR") {
      add("split", leaving ? -shares : shares);
      if (code === "SPR") reverse.set(`${date} ${symbol}`, (reverse.get(`${date} ${symbol}`) ?? 0) + (leaving ? -shares : shares));
    } else if (MOVES.has(code)) add(leaving ? "out" : "in", leaving ? -shares : shares);
    else add("other", shares); // kept, so the stock is marked as one to check
  }
  // A reverse split must leave fewer shares. If not, the file did not mark which went out.
  for (const [key, change] of reverse) {
    if (change < 0) continue;
    for (const t of out.trades) if (t.kind === "split" && `${t.date} ${t.symbol}` === key) { t.kind = "other"; t.shares = Math.abs(t.shares); }
  }
  if (!out.trades.length) throw new Error("There are no stock trades in this file. When you make the report, start it from the day you opened the account.");
  if (out.trades.length > MAX_TRADES) throw new Error(`This file has more than ${MAX_TRADES.toLocaleString("en-US")} trades. Make one report per year and upload them one by one.`);
  return out;
}

export type Owned = { symbol: string; shares: number; paid: number | null };

const DUST = 1e-6;

/**
 * What is left after a list of trades in one account: shares, and the average price paid for
 * them. The oldest shares are sold first, which is Robinhood's default. The price is null when
 * some of the shares left came without one. `check` lists stocks that do not add up, usually
 * because the report starts after the first buy, or that had an event we cannot read; those are left out of `owned`.
 */
export function ownedFrom(trades: Trade[]): { owned: Owned[]; check: string[] } {
  const bySymbol = new Map<string, Trade[]>();
  for (const t of trades) {
    const list = bySymbol.get(t.symbol);
    if (list) list.push(t); else bySymbol.set(t.symbol, [t]);
  }
  const owned: Owned[] = [], check: string[] = [];
  for (const [symbol, list] of [...bySymbol].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const lots: { shares: number; price: number | null }[] = [];
    const held = () => lots.reduce((s, l) => s + l.shares, 0);
    let ok = !list.some((t) => t.kind === "other");
    const days = [...new Set(list.map((t) => t.date))].sort();
    for (const d of ok ? days : []) {
      const today = list.filter((t) => t.date === d);
      // Splits take effect before the market opens. A reverse split is two rows: old shares out, new ones in.
      const change = today.filter((t) => t.kind === "split").reduce((s, t) => s + t.shares, 0);
      if (change) {
        const before = held(), ratio = (before + change) / before;
        if (!(before > DUST && ratio > 0)) { ok = false; break; }
        for (const l of lots) { l.shares *= ratio; if (l.price) l.price /= ratio; }
      }
      // The file does not give times. Adding before removing gives the same result, as the oldest go first.
      for (const t of today) if (t.shares > 0 && t.kind !== "split") lots.push({ shares: t.shares, price: t.price });
      let gone = -today.filter((t) => t.shares < 0 && t.kind !== "split").reduce((s, t) => s + t.shares, 0);
      while (gone > DUST && lots.length) {
        const n = Math.min(gone, lots[0].shares);
        lots[0].shares -= n; gone -= n;
        if (lots[0].shares <= DUST) lots.shift();
      }
      if (gone > DUST) { ok = false; break; }
    }
    if (!ok) { check.push(symbol); continue; }
    const shares = held();
    if (shares <= DUST) continue;
    const priced = lots.every((l) => l.price != null);
    owned.push({
      symbol,
      shares: Number(shares.toFixed(6)),
      paid: priced ? Number((lots.reduce((s, l) => s + l.shares * l.price!, 0) / shares).toFixed(6)) : null,
    });
  }
  return { owned, check };
}

/** Trades as the short rows sent to the server: [date, symbol, kind, shares, price]. */
export type TradeRow = [string, string, Kind, number, number | null];
export const toRows = (trades: Trade[]): TradeRow[] => trades.map((t) => [t.date, t.symbol, t.kind, t.shares, t.price]);

/** Checks rows that came from a browser. Null when any of them is not right. */
export function checkRows(rows: unknown): TradeRow[] | null {
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_TRADES) return null;
  for (const r of rows) {
    if (!Array.isArray(r) || r.length !== 5) return null;
    const [date, symbol, kind, shares, price] = r;
    const up = kind === "buy" || kind === "in" || kind === "other", down = kind === "sell" || kind === "out";
    if (typeof date !== "string" || day(date) !== date || typeof symbol !== "string" || cleanSymbol(symbol) !== symbol) return null;
    if (typeof shares !== "number" || !shares || !(Math.abs(shares) < 1e9) || !(up ? shares > 0 : down ? shares < 0 : kind === "split")) return null;
    if (price !== null && !(typeof price === "number" && price > 0 && price < 1e7)) return null;
  }
  return rows as TradeRow[];
}
