import assert from "node:assert/strict";
import test from "node:test";
import { ifSold, onSales, RATES, ratesOf, yearTax } from "../src/lib/tax-estimate.mjs";

const near = (a, b, within = 0.01) => assert.ok(Math.abs(a - b) < within, `${a} is not ${b}`);
const tax = (more) => yearTax({ year: "2026", status: "single", income: 0, short: 0, long: 0, ...more }).tax;

test("the tax on pay matches the base amounts in the IRS tables", () => {
  // Rev. Proc. 2025-32: single, over $50,400: $5,800 plus 22%. Joint, over $100,800: $11,600 plus 22%.
  near(tax({ income: 50400 + 16100 }), 5800);
  near(tax({ status: "joint", income: 100800 + 32200 }), 11600);
  near(tax({ income: 10000 }), 0);
});

test("each table goes up, and joint starts at twice single up to 32%", () => {
  for (const [y, all] of Object.entries(RATES)) for (const [name, r] of Object.entries(all)) {
    assert.equal(r.brackets.length, 6);
    assert.ok([...r.brackets].every((b, i) => !i || b > r.brackets[i - 1]), `${y} ${name}`);
    assert.ok(r.zero < r.fifteen);
  }
  for (const y of Object.values(RATES)) for (let i = 0; i < 5; i++) assert.equal(y.joint.brackets[i], 2 * y.single.brackets[i]);
});

test("the example given to members: $90,000 taxable, a gain of $5,000", () => {
  const pay = 90000 + 16100;
  near(tax({ income: pay, short: 5000 }) - tax({ income: pay }), 1100);
  near(tax({ income: pay, long: 5000 }) - tax({ income: pay }), 750);
});

test("long-term gains sit on top of pay: part at 0%, the rest at 15%", () => {
  const pay = 40000 + 16100; // $9,450 left at 0%
  near(tax({ income: pay, long: 20000 }) - tax({ income: pay }), (20000 - 9450) * 0.15);
  near(tax({ income: 6100, long: 30000 }), 0); // the unused deduction comes off, and the rest is at 0%
});

test("a short-term gain can cross into the next bracket", () => {
  near(tax({ income: 100000 + 16100, short: 10000 }) - tax({ income: 100000 + 16100 }), 5700 * 0.22 + 4300 * 0.24);
});

test("short and long losses and gains cancel out first", () => {
  const pay = 90000 + 16100, base = tax({ income: pay });
  near(tax({ income: pay, short: -2000, long: 5000 }) - base, 450);
  near(tax({ income: pay, short: 5000, long: -2000 }) - base, 660);
});

test("a net loss takes off up to $3,000 of other income, and the rest is left over", () => {
  const pay = 90000 + 16100, r = yearTax({ year: "2026", status: "single", income: pay, short: -4000, long: -6000 });
  near(r.tax - tax({ income: pay }), -660); near(r.over, 7000);
  near(yearTax({ year: "2026", status: "separate", income: pay, short: -4000, long: 0 }).over, 2500);
});

test("the 3.8% tax counts from $200,000 for a single person", () => {
  const more = (income, long) => tax({ income, long }) - tax({ income });
  near(more(195000, 10000), 1500 + 5000 * 0.038);
  near(more(300000, 10000), 1500 + 380);
});

test("selling nothing more, and selling at a loss after gains", () => {
  const year = { year: "2026", status: "single", income: 106100, short: 10000, long: 0 };
  near(onSales(year).pay, 14512); near(onSales(year).sales, 2200);
  const r = ifSold([lot("AAA", 100, 100, "2026-02-01", "2027-02-02")], [], () => 20, { ...who, short: 10000 });
  near(r.tax, -8000 * 0.22);
  near(onSales({ ...year, short: -5000 }).sales, -660);
});

test("a year without rates uses the newest before it", () => {
  assert.deepEqual([ratesOf("2026"), ratesOf("2027"), ratesOf("2030"), ratesOf("2020")], ["2026", "2027", "2027", "2026"]);
});

const lot = (s, shares, paid, from, year) => ({ s, account: "Individual", shares, paid, from, year });
const who = { today: "2026-12-28", status: "single", income: 106100, short: 0, long: 0 };

test("selling today against waiting for the one-year mark", () => {
  const lots = [lot("AAA", 100, 50, "2026-02-01", "2027-02-02"), lot("AAA", 100, 50, "2025-01-01", "2026-01-02")];
  const r = ifSold(lots, [], () => 100, who);
  near(r.worth, 20000); near(r.short, 5000); near(r.long, 5000); near(r.tax, 1850); near(r.taxLong, 1500);
  assert.equal(r.all, "2027-02-02");
  assert.equal(ifSold(lots.slice(1), [], () => 100, who).all, null);
});

test("losses already taken this year count, and only the sale is charged to the sale", () => {
  const r = ifSold([lot("AAA", 100, 50, "2025-01-01", "2026-01-02")], [], () => 100, { ...who, short: -2000 });
  near(r.tax, 450 + 440); // the $2,000 no longer comes off pay at 22%
});

test("a stock without a price is left out, and an IRA purchase blocks a loss", () => {
  const r = ifSold([lot("AAA", 100, 50, "2025-01-01", "2026-01-02"), lot("BBB", 10, 50, "2025-01-01", "2026-01-02")],
    [{ s: "AAA", shares: 40, day: "2026-12-20", free: "2027-01-20", auto: true, account: "Roth IRA", ira: true }], (s) => (s === "AAA" ? 40 : null), who);
  near(r.worth, 4000); near(r.blocked, 400); near(r.long, -600);
});
