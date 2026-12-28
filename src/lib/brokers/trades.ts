// A member's trades: reading them from Robinhood's account activity report, and working out
// from them what is owned today. Pure, and used by both the browser and the server: the
// report is read in the browser, so everything else in it (bank transfers, dividends,
// options) never leaves the member's computer.

import { cleanSymbol } from "./holdings";

export type Kind = "buy" | "sell" | "split" | "in" | "out" | "other" | "count";
/**
 * `shares` is the change: negative for sells, shares going out and reverse splits. A "count" is
 * not a trade but the number of shares a dividend was paid on, to check the trades against.
 * `auto` marks recurring investments and reinvested dividends.
 */
export type Trade = { date: string; symbol: string; kind: Kind; shares: number; price: number | null; auto?: boolean };

export type Report = {
  trades: Trade[];
  /** First and last day with any activity, not only trades. */
  from: string;
  to: string;
  /** Rows nothing is kept from, such as bank transfers and options. */
  skipped: number;
};

/** Someone with daily recurring investments in many stocks makes over 10,000 trades a year. */
const MAX_TRADES = 200_000;
/** Most rows sent to the server at once. */
export const MAX_ROWS = 10_000;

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
/** Shares that arrive or leave without a trade: gifts, transfers between brokers, spin-offs. Mergers and exchanges are read on their own. */
const MOVES = new Set(["REC", "ACATI", "ACATO", "SOFF"]);
const AUTO = /^(recurring|dividend reinvestment)$/im;
/** "Cash Div: R/D 2026-02-09 P/D 2026-02-12 - 12.5 shares at 0.26": the record date and the shares held then. */
const DIVIDEND = /R\/D (\d{4}-\d{2}-\d{2}).*? ([\d,.]+) shares/;

const weekBefore = (d: string) => new Date(Date.parse(d) - 7 * 86_400_000).toISOString().slice(0, 10);

/** Reads Robinhood's account activity report. Throws an Error with a message for the member. */
export function parseReport(text: string): Report {
  const rows = csvRows(text.replace(/^\uFEFF/, ""));
  const head = (rows[0] ?? []).map((h) => h.toLowerCase());
  const [iDay, iSym, iCode, iQty, iPrice, iAmount, iText] =
    ["activity date", "instrument", "trans code", "quantity", "price", "amount", "description"].map((n) => head.indexOf(n));
  if ([iDay, iSym, iCode, iQty].some((i) => i < 0)) {
    throw new Error("This does not look like Robinhood's account activity report. Choose the CSV file from Reports and statements, Reports.");
  }

  const out: Report = { trades: [], from: "", to: "", skipped: 0 };
  const reverse = new Map<string, number>(); // net change by day and stock
  const swaps = new Map<string, Trade[]>();
  const cancelled: Trade[] = [];
  for (const r of rows.slice(1)) {
    const date = day(r[iDay] ?? "");
    if (!date) continue; // the note at the end of the file
    if (!out.from || date < out.from) out.from = date;
    if (!out.to || date > out.to) out.to = date;

    const code = (r[iCode] ?? "").toUpperCase(), rawQty = r[iQty] ?? "", text = r[iText] ?? "";
    const paidOn = code === "CDIV" ? DIVIDEND.exec(text) : null, payer = paidOn && cleanSymbol(r[iSym]), counted = paidOn && size(paidOn[2]);
    if (payer && counted && day(paidOn[1])) {
      out.trades.push({ date: paidOn[1], symbol: payer, kind: "count", shares: counted, price: null });
      continue;
    }
    if (NOT_SHARES.has(code) || !r[iSym] || !rawQty) { out.skipped++; continue; }
    // An S after the number marks shares taken out of the account.
    const leaving = /s$/i.test(rawQty) || code === "ACATO";
    const symbol = cleanSymbol(r[iSym]), shares = size(rawQty.replace(/s$/i, ""));
    const add = (kind: Kind, change: number, price: number | null = null) => out.trades.push({ date, symbol: symbol!, kind, shares: change, price, auto: AUTO.test(text) });
    if (!symbol || !shares || shares >= 1e9) out.skipped++;
    else if (code === "BUY" || code === "SELL") {
      const total = size(r[iAmount] ?? "");
      const price = size(r[iPrice] ?? "") ?? (total ? total / shares : null);
      add(code === "BUY" ? "buy" : "sell", code === "BUY" ? shares : -shares, price && price < 1e7 ? price : null);
    } else if (code === "SPL" || code === "SPR") {
      add("split", leaving ? -shares : shares);
      if (code === "SPR") reverse.set(`${date} ${symbol}`, (reverse.get(`${date} ${symbol}`) ?? 0) + (leaving ? -shares : shares));
    } else if (code === "SXCH" || code === "MRGS") {
      const key = `${date} ${symbol}`, t: Trade = { date, symbol, kind: leaving ? "out" : "in", shares: leaving ? -shares : shares, price: null };
      swaps.set(key, [...(swaps.get(key) ?? []), t]);
    } else if (code === "BCXL") cancelled.push({ date, symbol, kind: "other", shares, price: null });
    else if (MOVES.has(code)) add(leaving ? "out" : "in", leaving ? -shares : shares);
    else add("other", shares); // kept, so the stock is marked as one to check
  }
  // Old shares exchanged for new ones of the same stock work like a split: what was paid carries over.
  for (const legs of swaps.values()) {
    const both = legs.some((t) => t.shares > 0) && legs.some((t) => t.shares < 0);
    out.trades.push(...legs.map((t) => (both ? { ...t, kind: "split" as const } : t)));
  }
  // A buy that was cancelled: take out the buy itself. Kept as unreadable when that buy is not found.
  for (const c of cancelled) {
    const since = weekBefore(c.date);
    const i = out.trades.findIndex((t) => t.kind === "buy" && t.symbol === c.symbol && t.shares === c.shares && t.date >= since && t.date <= c.date);
    if (i < 0) out.trades.push(c); else out.trades.splice(i, 1);
  }
  // A dividend can be for a day before the report starts, which it cannot be checked against.
  out.trades = out.trades.filter((t) => t.date >= out.from && t.date <= out.to);
  // A reverse split must leave fewer shares. If not, the file did not mark which went out.
  for (const [key, change] of reverse) {
    if (change < 0) continue;
    for (const t of out.trades) if (t.kind === "split" && `${t.date} ${t.symbol}` === key) { t.kind = "other"; t.shares = Math.abs(t.shares); }
  }
  if (out.trades.every((t) => t.kind === "count")) throw new Error("There are no stock trades in this file. When you make the report, start it from the day you opened the account.");
  if (out.trades.length > MAX_TRADES) throw new Error(`This file has more than ${MAX_TRADES.toLocaleString("en-US")} trades. Make a report for each year and upload them one by one.`);
  return out;
}

export type Owned = { symbol: string; shares: number; paid: number | null; /** day the oldest of these shares arrived */ since: string; /** true when `paid` depends on which shares were sold */ estimated: boolean };
/** What was sold of one stock on one day. `cost` is what those shares were bought for; null when not known. */
export type Sale = { symbol: string; date: string; proceeds: number | null; cost: number | null };

/**
 * Some shares that arrived on one day and left on one day (`to`, null while still held). `paid` and `got`
 * are the prices per share, null when they came or went without one. Shares and prices are counted as on the
 * day `on`: when they left, or the newest row about the stock, which can be a split. Unlike `owned`, never changed by typed-in averages.
 */
export type Piece = { symbol: string; from: string; to: string | null; on: string; shares: number; paid: number | null; got: number | null; auto: boolean };

/** The average cost Robinhood showed for the shares held at the end of a day, typed in by the member. */
export type Average = { symbol: string; on: string; shares: number; paid: number };

const DUST = 1e-6;
/** Robinhood rounds the shares from a split or a merger to 4 decimals, so later sells can be off by that much. */
const ROUNDED = 1e-4;

const daysApart = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

/** Whether a split of held shares comes to a ratio companies use: 2 for 1, 3 for 2, 1 for 10 and so on. */
function plainRatio(ratio: number): boolean {
  const r = ratio < 1 ? 1 / ratio : ratio;
  return [1, 2, 3, 4].some((d) => Math.abs(r * d - Math.round(r * d)) < 0.005 * r * d);
}

/**
 * What is left after a list of trades in one account: shares, and the average price paid for
 * them. The oldest shares are sold first, which is Robinhood's default, but people can pick others
 * and the report does not say so: after a sale of only part of a stock the price is an estimate,
 * until an average from Robinhood settles it. That also corrects what the shares sold so far had cost.
 * The price is null when some of the shares left came without one. `check` lists stocks that do not add up, usually
 * because the report starts after the first buy, or that had an event we cannot read; those are left out of `owned` and `sales`.
 */
export function ownedFrom(trades: Trade[], averages: Average[] = []): { owned: Owned[]; sales: Sale[]; check: string[]; pieces: Piece[]; splits: { symbol: string; date: string; ratio: number }[] } {
  const bySymbol = new Map<string, Trade[]>();
  for (const t of trades) {
    const list = bySymbol.get(t.symbol);
    if (list) list.push(t); else bySymbol.set(t.symbol, [t]);
  }
  const owned: Owned[] = [], sales: Sale[] = [], check: string[] = [], pieces: Piece[] = [], splits: { symbol: string; date: string; ratio: number }[] = [];
  for (const [symbol, list] of [...bySymbol].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const lots: { shares: number; price: number | null; /** the price before any average corrects it */ first: number | null; from: string; auto: boolean }[] = [];
    const sold: Sale[] = [], left: Piece[] = [];
    const held = () => lots.reduce((s, l) => s + l.shares, 0);
    let ok = !list.some((t) => t.kind === "other");
    const byDay = new Map<string, Trade[]>();
    for (const t of list) byDay.set(t.date, [...(byDay.get(t.date) ?? []), t]);
    let dust = DUST; // how far off the shares can be from rounding alone
    let part = { from: "", change: 0 }; // a split that is still missing rows
    const past: [string, number][] = []; // shares held at the end of each day
    let estimated = false;
    let average = averages.find((a) => a.symbol === symbol);
    const settle = () => {
      const a = average!, shares = held();
      average = undefined;
      // Trades added or changed since then: the average was for something else.
      if (Math.abs(shares - a.shares) > 0.001) return;
      const last = sold.at(-1), before = lots.some((l) => l.price == null) ? null : lots.reduce((s, l) => s + l.shares * l.price!, 0);
      // Every share bought is either still held or was sold, so what one side gains in cost the other loses.
      if (last?.cost != null && before != null) last.cost += before - shares * a.paid;
      for (const l of lots) l.price = a.paid;
      estimated = false;
    };
    for (const [d, today] of ok ? [...byDay].sort(([a], [b]) => (a < b ? -1 : 1)) : []) {
      if (average && d > average.on) settle();
      // Splits take effect before the market opens. A reverse split is two rows: old shares out, new ones in.
      let change = today.filter((t) => t.kind === "split").reduce((s, t) => s + t.shares, 0);
      if (part.from && daysApart(part.from, d) > 5) { ok = false; break; }
      if (change) {
        change += part.change;
        const before = held(), ratio = (before + change) / before;
        if (!(before > DUST && ratio > 0)) { ok = false; break; }
        // An odd ratio means there were more shares than the trades show, or that the rest of the split
        // comes a day or two later, which happens when some shares were bought just before it.
        if (plainRatio(ratio)) {
          for (const l of lots) { l.shares *= ratio; if (l.price) l.price /= ratio; if (l.first) l.first /= ratio; }
          splits.push({ symbol, date: d, ratio });
          dust = dust * Math.max(1, ratio) + ROUNDED;
          part = { from: "", change: 0 };
        } else part = { from: part.from || d, change };
      }
      if (today.some((t) => t.kind === "in" || t.kind === "out")) dust += ROUNDED;
      // The file does not give times, but lists the newest first. Adding before removing gives the same result, as the oldest go first.
      for (const t of today.toReversed()) if (t.shares > 0 && t.kind !== "split" && t.kind !== "count") lots.push({ shares: t.shares, price: t.price, first: t.price, from: d, auto: !!t.auto });
      let gone = -today.filter((t) => t.shares < 0 && t.kind !== "split").reduce((s, t) => s + t.shares, 0);
      const sells = today.filter((t) => t.kind === "sell");
      let toSell = -sells.reduce((s, t) => s + t.shares, 0), cost: number | null = 0;
      const got = sells.some((t) => t.price == null) ? null : sells.reduce((s, t) => s + t.shares * t.price!, 0) / -toSell;
      while (gone > DUST && lots.length) {
        const n = Math.min(gone, lots[0].shares), part = Math.min(n, toSell); // the rest left without being sold
        if (part > 0) { cost = cost == null || lots[0].price == null ? null : cost + part * lots[0].price; toSell -= part; }
        const { from, first, auto } = lots[0];
        if (part > DUST) left.push({ symbol, from, to: d, on: d, shares: part, paid: first, got, auto });
        if (n - part > DUST) left.push({ symbol, from, to: d, on: d, shares: n - part, paid: first, got: null, auto });
        lots[0].shares -= n; gone -= n;
        if (lots[0].shares <= DUST) lots.shift();
      }
      if (gone > dust) { ok = false; break; }
      if (sells.length) sold.push({ symbol, date: d, cost, proceeds: sells.some((t) => t.price == null) ? null : sells.reduce((s, t) => s - t.shares * t.price!, 0) });
      if (held() <= dust) estimated = false;
      else if (sells.length || today.some((t) => t.kind === "out")) estimated = true;
      past.push([d, held()]);
      // A dividend on more shares than the trades add up to means earlier buys are missing. Trades take
      // a day or more to settle, so go by the most held in the week before.
      const week = weekBefore(d);
      const first = past.findLastIndex(([p]) => p < week); // what was held as that week began
      const most = Math.max(0, ...past.slice(Math.max(0, first)).map(([, n]) => n));
      if (today.some((t) => t.kind === "count" && t.shares > most + 0.001)) { ok = false; break; }
    }
    if (!ok || part.from) { check.push(symbol); continue; }
    if (average) settle();
    sales.push(...sold);
    for (const p of left) pieces.push(p);
    const shares = held();
    if (shares <= dust) continue;
    const on = list.reduce((d, t) => (t.date > d ? t.date : d), "");
    for (const l of lots) pieces.push({ symbol, from: l.from, to: null, on, shares: l.shares, paid: l.first, got: null, auto: l.auto });
    const priced = lots.every((l) => l.price != null);
    owned.push({
      symbol,
      shares: Number(shares.toFixed(6)),
      paid: priced ? Number((lots.reduce((s, l) => s + l.shares * l.price!, 0) / shares).toFixed(6)) : null,
      since: lots[0].from,
      estimated: estimated || !priced,
    });
  }
  return { owned, sales, check, pieces, splits };
}

/** Trades as the short rows sent to the server: [date, symbol, kind, shares, price, auto]. */
export type TradeRow = [string, string, Kind, number, number | null, boolean];
export const toRows = (trades: Trade[]): TradeRow[] => trades.map((t) => [t.date, t.symbol, t.kind, t.shares, t.price, !!t.auto]);

export type Batch = { from: string; to: string; rows: TradeRow[] };

/** Cuts a report into parts small enough to send, each covering whole days, together covering all of them.
 * Save them in order: each replaces everything from its first day to the end of the report. */
export function batches(r: Report, max = 8000): Batch[] {
  const rows = toRows(r.trades).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const out: Batch[] = [];
  for (let i = 0; i < rows.length; ) {
    let end = Math.min(i + max, rows.length);
    if (end < rows.length) while (end > i + 1 && rows[end][0] === rows[end - 1][0]) end--;
    out.push({ from: out.length ? rows[i][0] : r.from, to: r.to, rows: rows.slice(i, end) });
    i = end;
  }
  return out;
}

/** Checks rows that came from a browser. Null when any of them is not right. */
export function checkRows(rows: unknown): TradeRow[] | null {
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_ROWS) return null;
  for (const r of rows) {
    if (!Array.isArray(r) || r.length !== 6 || typeof r[5] !== "boolean") return null;
    const [date, symbol, kind, shares, price] = r;
    const up = kind === "buy" || kind === "in" || kind === "other" || kind === "count", down = kind === "sell" || kind === "out";
    if (typeof date !== "string" || day(date) !== date || typeof symbol !== "string" || cleanSymbol(symbol) !== symbol) return null;
    if (typeof shares !== "number" || !shares || !(Math.abs(shares) < 1e9) || !(up ? shares > 0 : down ? shares < 0 : kind === "split")) return null;
    if (price !== null && !(typeof price === "number" && price > 0 && price < 1e7)) return null;
  }
  return rows as TradeRow[];
}
