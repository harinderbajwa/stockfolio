// The two dates that change what a sale does to a tax bill, worked out from a member's own uploaded trades: the day a
// purchase has been held for more than a year, and the 30 days around a sale at a loss. It counts and never says what
// to do. Every stock gets the same arithmetic. No AI. Pure, so tests/tax-dates.test.mjs can check it.
//
// The rules, for US federal tax:
//  - More than a year: counted from the day after the purchase (IRS Topic 409). Shares bought on the last day of a month
//    count from the first day of the next one (Rev. Rul. 66-7).
//  - The 30-day rule, or "wash sale" (26 CFR 1.1091-1): a loss does not count now for as many shares as were bought from
//    30 days before to 30 days after the sale. Losses go in the order of the sales, purchases earliest first, and each
//    share bought blocks one share sold. The blocked loss is added to what the new shares cost, and the time the old ones were
//    held to theirs (26 USC 1223(3)). When the new shares are in an IRA, the loss is gone (Rev. Rul. 2008-5).
// Not seen here: accounts that were not uploaded, a spouse's account, options, and a different fund or share class
// that the IRS may find substantially identical.

const DAY = 86_400_000, DUST = 1e-6;
/** @type {(d: string, n: number) => string} */
export const later = (d, n) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
/** @type {(a: string, b: string) => number} */
export const daysTo = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
export const WINDOW = 30;

/** The first day a sale counts as held for more than a year. @param {string} bought */
export function yearOn(bought) {
  const [y, m] = bought.split("-").map(Number);
  if (later(bought, 1).endsWith("-01")) return new Date(Date.UTC(y + 1, m, 1)).toISOString().slice(0, 10);
  return later(`${y + 1}${bought.slice(4)}`, 1);
}

/**
 * @typedef {{ symbol: string, from: string, to: string | null, on: string, shares: number, paid: number | null, got: number | null, auto: boolean }} Piece see ownedFrom in brokers/trades.ts
 * @typedef {{ symbol: string, date: string, ratio: number }} Split
 * @typedef {{ name: string, ira: boolean, pieces: Piece[], splits: Split[] }} Account
 * @typedef {{ day: string, auto: boolean, account: string, ira: boolean }} Buy
 * @typedef {{ s: string, day: string, account: string, later: number, gone: number, by: Buy[] }} Blocked a sale whose loss does not count now. later: the part added to what the new shares cost, less what came back when those were sold in the same year. gone: the part lost because an IRA bought them
 * @typedef {{ s: string, day: string, loss: number, free: string }} Open a loss that counts for now, and the first day a purchase no longer touches it
 * @typedef {{ s: string, account: string, shares: number, paid: number, from: string, year: string }} Lot shares still held in a taxable account. paid: per share, with blocked losses added. year: see yearOn
 * @typedef {{ s: string, shares: number, free: string } & Buy} Recent shares bought in the last 30 days that have not blocked a loss yet
 * @typedef {{ gains: number, losses: number, blocked: number, short: number, long: number, unknown: string[] }} Year short, long: gains less losses that count, of shares held up to a year and for longer
 * @typedef {{ years: Record<string, Year>, blocked: Blocked[], open: Open[], lots: Lot[], recent: Recent[], undated: string[] }} TaxDates undated: held, but the price or the day of a purchase is not in the report
 */

/** @param {Account[]} accounts @param {string} today @returns {TaxDates} */
export function readTaxDates(accounts, today) {
  /** @typedef {{ s: string, from: string, counted: string, to: string | null, shares: number, paid: number, got: number | null, auto: boolean, account: string, ira: boolean, used: boolean, blocked: { row: Blocked, each: number } | null }} Part blocked: the loss per share that was added to its price */
  /** @type {Map<string, Part[]>} */
  const byStock = new Map();
  /** @type {TaxDates} */
  const out = { years: {}, blocked: [], open: [], lots: [], recent: [], undated: [] };
  const year = (/** @type {string} */ d) => (out.years[d.slice(0, 4)] ??= { gains: 0, losses: 0, blocked: 0, short: 0, long: 0, unknown: [] });
  const undated = new Set();
  for (const a of accounts) for (const p of a.pieces) {
    if (p.paid == null) { // came without a price, such as from another broker: not a purchase on that day either
      if (!a.ira && !p.to) undated.add(p.symbol);
      if (!a.ira && p.to && p.got != null && !year(p.to).unknown.includes(p.symbol)) year(p.to).unknown.push(p.symbol);
      continue;
    }
    // Everything in today's shares, so that shares from before and after a split can be compared.
    const grown = a.splits.filter((x) => x.symbol === p.symbol && x.date > p.on).reduce((t, x) => t * x.ratio, 1);
    const part = { s: p.symbol, from: p.from, counted: p.from, to: p.to, shares: p.shares * grown, paid: p.paid / grown, got: p.got == null ? null : p.got / grown, auto: p.auto, account: a.name, ira: a.ira, used: false, blocked: null };
    const list = byStock.get(p.symbol);
    if (list) list.push(part); else byStock.set(p.symbol, [part]);
  }

  for (const [s, parts] of byStock) {
    parts.sort((a, b) => a.from.localeCompare(b.from));
    const sales = parts.filter((p) => p.to && p.got != null && !p.ira).sort((a, b) => /** @type {string} */ (a.to).localeCompare(/** @type {string} */ (b.to)) || a.from.localeCompare(b.from));
    /** @type {Map<string, Blocked>} */
    const rows = new Map();
    while (sales.length) {
      const sale = /** @type {Part} */ (sales.shift()), day = /** @type {string} */ (sale.to), got = /** @type {number} */ (sale.got), y = year(day), term = day >= yearOn(sale.counted) ? "long" : "short";
      const each = sale.paid - got;
      if (sale.blocked?.row.day.startsWith(day.slice(0, 4))) { // that loss is part of this sale now
        const back = sale.blocked.each * sale.shares;
        y.blocked -= back; sale.blocked.row.later -= back;
      }
      if (each <= 0) { y.gains -= each * sale.shares; y[term] -= each * sale.shares; continue; }
      let left = sale.shares;
      const first = later(day, -WINDOW), last = later(day, WINDOW);
      for (let i = 0; i < parts.length && left > DUST; i++) {
        const p = parts[i];
        if (p.from > last) break;
        // Shares that left by that day are not what replaced the ones sold.
        if (p === sale || p.used || p.from < first || (p.to && p.to <= day)) continue;
        const n = Math.min(left, p.shares);
        if (p.shares - n > DUST) { // only some of them are matched: the rest can still block another loss
          const rest = { ...p, shares: p.shares - n };
          p.shares = n;
          parts.splice(i + 1, 0, rest);
          const at = sales.indexOf(p);
          if (at >= 0) sales.splice(at + 1, 0, rest);
        }
        p.used = true;
        const key = `${day} ${sale.account}`, row = rows.get(key) ?? { s, day, account: sale.account, later: 0, gone: 0, by: [] };
        rows.set(key, row);
        if (p.ira) row.gone += each * n;
        else { row.later += each * n; p.paid += each; p.blocked = { row, each }; p.counted = later(p.from, -daysTo(sale.counted, day)); }
        if (!row.by.some((b) => b.day === p.from && b.account === p.account)) row.by.push({ day: p.from, auto: p.auto, account: p.account, ira: p.ira });
        y.blocked += each * n;
        left -= n;
      }
      if (left <= DUST) continue;
      y.losses += each * left;
      y[term] -= each * left;
      if (last < today) continue;
      const open = out.open.find((o) => o.s === s);
      if (!open) out.open.push({ s, day, loss: each * left, free: later(last, 1) });
      else { open.loss += each * left; if (day > open.day) { open.day = day; open.free = later(last, 1); } }
    }
    out.blocked.push(...rows.values());
    for (const p of parts) {
      if (p.to) continue;
      if (!p.used && p.from >= later(today, -WINDOW)) out.recent.push({ s, shares: p.shares, day: p.from, free: later(p.from, WINDOW + 1), auto: p.auto, account: p.account, ira: p.ira });
      if (!p.ira) out.lots.push({ s, account: p.account, shares: p.shares, paid: p.paid, from: p.from, year: yearOn(p.counted) });
    }
  }
  out.undated = [...undated].sort();
  out.blocked.sort((a, b) => b.day.localeCompare(a.day) || a.s.localeCompare(b.s));
  out.open.sort((a, b) => a.free.localeCompare(b.free) || a.s.localeCompare(b.s));
  return out;
}

/** The last day a sale counts for a year: December 31, or the Friday before it. @param {number} y */
export function lastDay(y) {
  const d = `${y}-12-31`, week = new Date(d).getUTCDay();
  return later(d, week === 0 ? -2 : week === 6 ? -1 : 0);
}

/**
 * Per stock, the shares that have not been held for a year yet, the next to get there first. Someone who buys every
 * week has many purchases, so those that follow within 30 days of the first are taken together.
 * @param {Lot[]} lots @param {string} today
 */
export function countdown(lots, today) {
  /** @type {Map<string, Lot[]>} */
  const by = new Map();
  for (const l of lots) by.set(l.s, [...(by.get(l.s) ?? []), l]);
  const sum = (/** @type {Lot[]} */ list) => list.reduce((t, l) => t + l.shares, 0);
  return [...by].flatMap(([s, list]) => {
    const young = list.filter((l) => l.year > today).sort((a, b) => a.year.localeCompare(b.year));
    if (!young.length) return [];
    const day = young[0].year, next = young.filter((l) => l.year <= later(day, WINDOW));
    return [{ s, day, to: next[next.length - 1].year, days: daysTo(today, day), shares: sum(next), cost: next.reduce((t, l) => t + l.shares * l.paid, 0), over: sum(list) - sum(young), all: sum(list) }];
  }).sort((a, b) => a.day.localeCompare(b.day) || a.s.localeCompare(b.s));
}

/**
 * Stocks where a sale at a loss today would not fully count, because some were bought in the last 30 days: on how many
 * of the shares now below their price, up to which loss, and until when. A to Z.
 * @param {Pick<TaxDates, "lots" | "recent">} tax @param {(s: string) => number | null} price @param {string} today
 */
export function trapped({ lots, recent }, price, today) {
  return [...new Set(recent.map((r) => r.s))].sort().flatMap((s) => {
    const now = price(s), buys = recent.filter((r) => r.s === s);
    if (now == null) return [];
    const first = later(today, -WINDOW), down = lots.filter((l) => l.s === s && l.from < first && l.paid > now).sort((a, b) => b.paid - a.paid);
    let left = Math.min(buys.reduce((t, b) => t + b.shares, 0), down.reduce((t, l) => t + l.shares, 0)), loss = 0;
    const shares = left;
    if (shares <= DUST) return [];
    for (const l of down) { const n = Math.min(left, l.shares); loss += n * (l.paid - now); left -= n; }
    const last = buys.reduce((a, b) => (b.day > a.day ? b : a));
    return [{ s, shares, loss, last, free: last.free, ira: buys.some((b) => b.ira) }];
  });
}
