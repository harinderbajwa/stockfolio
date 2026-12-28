// What a sale would do to a member's US federal tax: an estimate from the shares in their own report, today's price and
// two answers (how they file and about what they earn). The answers stay in the browser. It compares and never says
// which is better. No AI. Pure, so tests/tax-estimate.test.mjs can check it.
//
// Tax with the sales minus tax without them, both worked out in full, because a gain can lift part of itself into the next
// bracket. Left out: state tax, dividends, other gains and losses, credits, losses carried over from earlier
// years, and the higher rate on gold and silver funds.

/** @typedef {'single' | 'joint' | 'head' | 'separate'} Status */
/** @typedef {{ deduction: number, brackets: number[], zero: number, fifteen: number }} Rates brackets: where the 12, 22, 24, 32, 35 and 37% rates begin. zero, fifteen: up to where long-term gains are taxed at 0 and 15% */

const STEPS = [0.1, 0.12, 0.22, 0.24, 0.32, 0.35, 0.37];
/** Rev. Proc. 2025-32 (2026) and 2026-35 (2027). The next year comes out each fall. @type {Record<string, Record<Status, Rates>>} */
export const RATES = {
  2026: {
    single: { deduction: 16100, brackets: [12400, 50400, 105700, 201775, 256225, 640600], zero: 49450, fifteen: 545500 },
    joint: { deduction: 32200, brackets: [24800, 100800, 211400, 403550, 512450, 768700], zero: 98900, fifteen: 613700 },
    head: { deduction: 24150, brackets: [17700, 67450, 105700, 201750, 256200, 640600], zero: 66200, fifteen: 579600 },
    separate: { deduction: 16100, brackets: [12400, 50400, 105700, 201775, 256225, 384350], zero: 49450, fifteen: 306850 },
  },
  2027: {
    single: { deduction: 16600, brackets: [12800, 52025, 109125, 208325, 264550, 661375], zero: 51050, fifteen: 563200 },
    joint: { deduction: 33200, brackets: [25600, 104050, 218250, 416650, 529100, 793650], zero: 102100, fifteen: 633600 },
    head: { deduction: 24925, brackets: [18250, 69650, 109100, 208300, 264550, 661350], zero: 68350, fifteen: 598400 },
    separate: { deduction: 16600, brackets: [12800, 52025, 109125, 208325, 264550, 396825], zero: 51050, fifteen: 316800 },
  },
};
/** The 3.8% net investment income tax starts here (IRS Topic 559), and the most of a net loss that comes off other income (Topic 409). @type {Record<Status, { surtax: number, loss: number }>} */
const FIXED = { single: { surtax: 200000, loss: 3000 }, joint: { surtax: 250000, loss: 3000 }, head: { surtax: 200000, loss: 3000 }, separate: { surtax: 125000, loss: 1500 } };

/** The newest year we have the rates of, up to the one asked for. @param {string} year */
export const ratesOf = (year) => Object.keys(RATES).filter((y) => y <= year).sort().at(-1) ?? Object.keys(RATES).sort()[0];

/** @param {number} income @param {number[]} brackets */
const ordinary = (income, brackets) => STEPS.reduce((t, rate, i) => t + rate * Math.max(0, Math.min(income, brackets[i] ?? Infinity) - (brackets[i - 1] ?? 0)), 0);

/**
 * Federal tax for a year. Short and long are the year's gains less its losses, for shares held up to a year and for longer.
 * @param {{ year: string, status: Status, income: number, short: number, long: number }} x income: before deductions
 * @returns {{ tax: number, over: number }} over: the net loss left for later years
 */
export function yearTax({ year, status, income, short, long }) {
  const r = RATES[ratesOf(year)][status], fixed = FIXED[status], net = short + long;
  const off = Math.max(0, Math.min(-net, fixed.loss)); // a net loss comes off other income, up to a limit
  const longGain = Math.max(0, Math.min(long, net)), shortGain = Math.max(0, net - longGain);
  const pay = income - off + shortGain - r.deduction, base = Math.max(0, pay), gain = Math.max(0, longGain + Math.min(0, pay)); // a deduction the pay doesn't use up comes off the gain
  const at = (/** @type {number} */ from, /** @type {number} */ to) => Math.max(0, Math.min(base + gain, to) - Math.max(base, from));
  const surtax = 0.038 * Math.min(Math.max(0, net), Math.max(0, income - off + Math.max(0, net) - fixed.surtax));
  return { tax: ordinary(base, r.brackets) + 0.15 * at(r.zero, r.fifteen) + 0.2 * at(r.fifteen, Infinity) + surtax, over: Math.max(0, -net - off) };
}

/**
 * What the sales already made in a year add to its tax, below 0 when they take some off, beside the tax on pay alone.
 * @param {{ year: string, status: Status, income: number, short: number, long: number }} x
 */
export function onSales(x) {
  const pay = yearTax({ ...x, short: 0, long: 0 }).tax;
  return { sales: yearTax(x).tax - pay, pay };
}

/**
 * @typedef {import("./tax-dates.mjs").Lot} Lot
 * @typedef {import("./tax-dates.mjs").Recent} Recent
 * @typedef {{ worth: number, short: number, long: number, tax: number, taxLong: number, over: number, all: string | null, blocked: number }} Sold
 *   short, long: gains less losses of the shares sold. tax: what the sale adds to the year's tax, below 0 when it takes some
 *   off. taxLong: the same if all of them had been held for over a year. over: net loss left for later years. all: the day
 *   the last of them passes one year, null when all have. blocked: losses an IRA purchase of the last 30 days blocks
 */

/**
 * If these shares were sold today, on top of what was already sold this year.
 * @param {Lot[]} lots @param {Recent[]} recent @param {(s: string) => number | null} price
 * @param {{ today: string, status: Status, income: number, short: number, long: number }} x short, long: of the sales already made this year
 * @returns {Sold}
 */
export function ifSold(lots, recent, price, { today, status, income, short, long }) {
  const out = { worth: 0, short: 0, long: 0, tax: 0, taxLong: 0, over: 0, all: /** @type {string | null} */ (null), blocked: 0 };
  /** @type {Map<string, number>} */
  const ira = new Map(); // all the shares of a stock go, so only those bought in an IRA are left to block a loss
  for (const r of recent) if (r.ira) ira.set(r.s, (ira.get(r.s) ?? 0) + r.shares);
  for (const l of [...lots].sort((a, b) => a.from.localeCompare(b.from))) {
    const now = price(l.s);
    if (now == null) continue;
    let shares = l.shares;
    out.worth += shares * now;
    if (l.paid > now) {
      const n = Math.min(shares, ira.get(l.s) ?? 0);
      if (n) { ira.set(l.s, (ira.get(l.s) ?? 0) - n); out.blocked += n * (l.paid - now); shares -= n; }
    }
    const old = l.year <= today;
    out[old ? "long" : "short"] += shares * (now - l.paid);
    if (!old && (!out.all || l.year > out.all)) out.all = l.year;
  }
  const same = { year: today.slice(0, 4), status, income }, before = yearTax({ ...same, short, long }).tax, now = yearTax({ ...same, short: short + out.short, long: long + out.long });
  out.tax = now.tax - before;
  out.over = now.over;
  out.taxLong = yearTax({ ...same, short, long: long + out.short + out.long }).tax - before;
  return out;
}
