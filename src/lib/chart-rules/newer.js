// Plain figures of a report that came out after data/company-rating/ratings.json was made. That file is made by the data
// service, which checks each company's labels against its printed pages. Here we don't choose labels again: a label may
// be used only if it gives exactly the figure of the file for the old report. What fails that is left out.
// Measured on past reports, see NEWER_TEST. Pure functions, no I/O.

/**
 * 700 companies picked at random, one quarter earlier, without lenders: how often a figure read this way was within 0.1% of what
 * the data service read from the newer report, and how many it could read of those there were. Cash and shares could not be
 * tested this way, because the service keeps no older ones.
 */
export const NEWER_TEST = { sales: { right: 429, read: 430, of: 488 }, profit: { right: 390, read: 402, of: 515 } };

// The labels of the data service (FLOWS and BALANCES in data-service/filings/figures.py)
const SALES = ['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'RevenueFromContractWithCustomerIncludingAssessedTax', 'SalesRevenueNet', 'SalesRevenueGoodsNet', 'RevenuesNetOfInterestExpense', 'RealEstateRevenueNet', 'RegulatedAndUnregulatedOperatingRevenue', 'OperatingLeasesIncomeStatementLeaseRevenue'];
const PROFIT = ['NetIncomeLoss', 'ProfitLoss', 'NetIncomeLossAvailableToCommonStockholdersBasic'];
const CASH = ['CashAndCashEquivalentsAtCarryingValue', 'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents', 'Cash'];
const INVESTMENTS = ['ShortTermInvestments', 'MarketableSecuritiesCurrent', 'AvailableForSaleSecuritiesDebtSecuritiesCurrent', 'AvailableForSaleSecuritiesCurrent'];
const BOUGHT = ['PaymentsToAcquireBusinessesNetOfCashAcquired', 'PaymentsToAcquireBusinessesAndInterestInAffiliates'];
const LARGE_PURCHASE = 0.1; // the same as in data-service/rating/app.py

const DAY = 86_400_000, days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY), near = (a, b, slack = 10) => Math.abs(days(a, b)) <= slack;
const back = (d, n) => new Date(Date.parse(d) - n * DAY).toISOString().slice(0, 10);

/** The newest version of each period under a label. */
function rowsOf(facts, label, unit = 'USD', family = 'us-gaap') {
  const kept = new Map();
  for (const r of facts?.[family]?.[label]?.units?.[unit] ?? []) {
    const key = `${r.start ?? ''} ${r.end}`, old = kept.get(key);
    if (!old || r.filed >= old.filed) kept.set(key, r);
  }
  return [...kept.values()];
}
const over = (rows, end, from, to) => rows.filter(r => r.start && near(r.end, end)).find(r => { const n = days(r.start, r.end) + 1; return n >= from && n <= to; });

/** The last four quarters together, up to a day: a full year, or the last year plus this year so far, minus the same part of last year. */
export function yearTo(rows, end) {
  const whole = over(rows, end, 350, 380);
  if (whole) return whole.val;
  for (const now of rows.filter(r => r.start && near(r.end, end) && days(r.start, r.end) < 300).sort((a, b) => a.start < b.start ? -1 : 1)) {
    const year = over(rows, back(now.start, 1), 350, 380);
    const before = year && rows.find(r => r.start && near(r.start, year.start) && near(r.end, back(now.end, 365)));
    if (before) return year.val + now.val - before.val;
  }
  return null;
}
/** The newest quarter by itself. In a yearly report it is the year minus its first nine months. */
export function quarterTo(rows, end) {
  const one = over(rows, end, 80, 100);
  if (one) return one.val;
  const year = over(rows, end, 350, 380), nine = year && rows.find(r => r.start && near(r.start, year.start) && near(r.end, back(year.end, 91), 12));
  return nine ? year.val - nine.val : null;
}
const at = (rows, end) => rows.find(r => !r.start && near(r.end, end, 3))?.val ?? null;
/** The file keeps six digits. */
const same = (a, b) => a != null && b != null && Math.abs(a - b) <= 2e-6 * Math.max(Math.abs(a), Math.abs(b));

/** What the labels that gave `old` at the old day give at the new one. Null when none did, or when they no longer agree. */
function follow(rows, read, old, from, to) {
  if (old == null) return null;
  const found = rows.filter(r => same(read(r, from), old)).map(r => read(r, to)).filter(v => v != null);
  return found.length && found.every(v => same(v, found[0])) ? found[0] : null;
}

/**
 * The figures of the newer report, or null when its sales and profit are both unknown (the SEC adds a report's figures a little later than the report).
 * @param {any} facts `facts` of the SEC's companyfacts
 * @param {{ sales: number | null, profit: number | null, quarter: number | null, cash: number | null, shares: number | null, end: string, filed: string }} old
 * @param {{ end: string, filed: string, accession: string }} report
 */
export function newerFigures(facts, old, report) {
  const rows = labels => labels.map(l => rowsOf(facts, l)).filter(r => r.length), from = old.end, to = report.end;
  const sales = rows(SALES), line = sales.filter(r => same(yearTo(r, from), old.sales));
  const now = follow(sales, yearTo, old.sales, from, to), agree = (read, day) => { const v = line.map(r => read(r, day)).filter(x => x != null); return v.length && v.every(x => same(x, v[0])) ? v[0] : null; };
  const profit = follow(rows(PROFIT), yearTo, old.profit, from, to);
  if (now == null && profit == null) return null;
  const cash = rows(CASH), alone = follow(cash, at, old.cash, from, to);
  let both = null;
  if (alone == null && old.cash != null) for (const c of cash) for (const i of rows(INVESTMENTS)) if (both == null && same((at(c, from) ?? NaN) + (at(i, from) ?? NaN), old.cash) && at(c, to) != null && at(i, to) != null) both = at(c, to) + at(i, to);
  const counts = facts?.dei?.EntityCommonStockSharesOutstanding?.units?.shares ?? [];
  const counted = counts.filter(r => r.filed === old.filed && same(r.val, old.shares)), next = counts.filter(r => r.accn === report.accession);
  const spent = rows(BOUGHT).map(r => yearTo(r, to)).find(v => v != null), owned = at(rowsOf(facts, 'Assets'), back(to, 365));
  return {
    shares: counted.length && next.length === 1 ? next[0].val : null, sales: now, salesBefore: now == null ? null : agree(yearTo, back(to, 365)), profit, cash: alone ?? both,
    quarter: now == null ? null : agree(quarterTo, to), quarterBefore: now == null ? null : agree(quarterTo, back(to, 365)),
    bought: spent && owned && spent >= LARGE_PURCHASE * owned ? spent : null,
  };
}

/** All labels that carry one figure: those that give the figure of the file today, and any that gave the same amounts over the same periods before.
 * Companies change labels, most of them in 2018, and the periods that both cover tie the two together. */
function family(facts, labels, read, value, end) {
  const all = labels.map(l => rowsOf(facts, l)).filter(r => r.length), own = new Set(all.filter(r => same(read(r, end), value)));
  const key = r => `${r.start ?? ''} ${r.end}`;
  for (let grown = own.size > 0; grown;) {
    grown = false;
    const known = new Map([...own].flat().map(r => [key(r), r.val]));
    for (const r of all) {
      if (own.has(r)) continue;
      const both = r.filter(x => known.has(key(x)));
      if (both.length >= 3 && both.every(x => same(x.val, known.get(key(x))))) { own.add(r); grown = true; }
    }
  }
  return labels.filter(l => { const r = rowsOf(facts, l); return [...own].some(o => o.length === r.length && o[0] === r[0]); });
}

/**
 * What a company's reports showed before one day: only figures filed before it count, also when a later report changed them.
 * Null when there was no report of the last seven months, or when we can't tell which figures are the right ones.
 * @param {any} facts `facts` of the SEC's companyfacts
 * @param {{ sales: number | null, profit: number | null, cash: number | null, shares: number | null, end: string, filed: string }} now today's figures from the file, to know the labels by
 * @param {string} day
 */
export function figuresBefore(facts, now, day) {
  const seen = r => r.filed < day, then = { 'us-gaap': {}, dei: {} };
  for (const fam of ['us-gaap', 'dei']) for (const [label, x] of Object.entries(facts?.[fam] ?? {})) then[fam][label] = { units: Object.fromEntries(Object.entries(x.units).map(([u, rows]) => [u, rows.filter(seen)])) };
  const pick = (labels, read, value) => value == null ? [] : family(facts, labels, read, value, now.end).map(l => rowsOf(then, l)).filter(r => r.length);
  const sales = pick(SALES, yearTo, now.sales), profit = pick(PROFIT, yearTo, now.profit), cash = pick(CASH, at, now.cash);
  const end = [...sales, ...profit].flat().filter(r => /^10-[KQ]/.test(r.form)).reduce((m, r) => r.end > m ? r.end : m, '');
  if (!end || days(end, day) > 213) return null;
  const agree = (rows, read, d) => { const v = rows.map(r => read(r, d)).filter(x => x != null); return v.length && v.every(x => same(x, v[0])) ? v[0] : null; };
  const year = agree(sales, yearTo, end), made = agree(profit, yearTo, end), before = back(end, 365);
  if (year == null && made == null) return null;
  const filed = [...sales, ...profit].flat().filter(r => r.end === end).reduce((m, r) => !m || r.filed < m ? r.filed : m, '');
  const every = facts?.dei?.EntityCommonStockSharesOutstanding?.units?.shares ?? [], one = every.filter(r => r.filed === now.filed && same(r.val, now.shares)).length > 0;
  const last = every.filter(seen).reduce((m, r) => r.filed > m ? r.filed : m, ''), counts = every.filter(r => r.filed === last);
  return {
    shares: one && counts.length === 1 && days(last, day) <= 213 ? counts[0].val : null, sales: year, salesBefore: year == null ? null : agree(sales, yearTo, before), profit: made,
    cash: agree(cash, at, end), quarter: agree(sales, quarterTo, end), quarterBefore: agree(sales, quarterTo, before), debt: null, bought: null, end, filed, /** the day the shares were reported */ counted: last,
  };
}
