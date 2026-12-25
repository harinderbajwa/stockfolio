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
