import assert from "node:assert/strict";
import test from "node:test";
import { readLosses, riseAfter, sizeOf } from "../src/lib/losses.mjs";
import { readTaxDates } from "../src/lib/tax-dates.mjs";

const near = (a, b, within = 0.01) => assert.ok(Math.abs(a - b) < within, `${a} is not ${b}`);
const line = (s, shares, paid, price) => ({ s, shares, worth: shares * price, gain: shares * (price - paid), part: 0.1 });
const today = "2026-12-28", me = { status: "single", income: 90000 + 16100 };
const buy = (symbol, from, shares, paid) => ({ symbol, from, to: null, on: from, shares, paid, got: null, auto: false });
const report = (pieces, ira = []) => readTaxDates([{ name: "Individual", ira: false, pieces, splits: [] }, { name: "Roth IRA", ira: true, pieces: ira, splits: [] }], today);

test("only stocks below what was paid, A to Z", () => {
  const all = readLosses([line("ZZZ", 10, 100, 50), line("UP", 10, 50, 100), line("AAA", 10, 100, 80), { s: "NEW", shares: null, worth: null, gain: null, part: null }], null, null, today);
  assert.deepEqual(all.map((x) => x.s), ["AAA", "ZZZ"]);
  const z = all[1];
  near(z.lost, 500); near(z.down, 0.5); near(z.rise, 1);
  assert.equal(z.tax, null);
  assert.equal(sizeOf(z, "tax"), 0);
  assert.equal(sizeOf(z, "year"), 0);
});

test("the example given to members: $500 more takes the rise needed from 100% to 50%", () => {
  const [x] = readLosses([line("ZZZ", 10, 100, 50)], null, null, today);
  near(riseAfter(x, 500), 0.5);
  near(riseAfter(x, 0), 1);
});

test("less tax: a loss first comes off other income at the member's rate", () => {
  const tax = report([buy("ZZZ", "2026-03-02", 10, 100)]);
  const [x] = readLosses([line("ZZZ", 10, 100, 50)], tax, me, today);
  near(x.tax, 500 * 0.22);
  near(sizeOf(x, "tax"), 110);
  assert.equal(readLosses([line("ZZZ", 10, 100, 50)], tax, null, today)[0].tax, null);
});

test("a loss above $3,000 comes off other income only in part this year", () => {
  const [x] = readLosses([line("ZZZ", 100, 100, 50)], report([buy("ZZZ", "2026-03-02", 100, 100)]), me, today);
  near(x.tax, 3000 * 0.22); near(x.over, 2000);
});

test("a report with more shares than they own now is not used", () => {
  const [x] = readLosses([line("ZZZ", 4, 100, 50)], report([buy("ZZZ", "2026-03-02", 10, 100)]), me, today);
  assert.equal(x.dated, false); assert.equal(x.tax, null); assert.equal(x.year, null);
});

test("a loss an IRA purchase blocks is not counted", () => {
  const [x] = readLosses([line("ZZZ", 10, 100, 50)], report([buy("ZZZ", "2026-03-02", 10, 100)], [buy("ZZZ", "2026-12-15", 10, 50)]), me, today);
  near(x.tax, 0);
  assert.equal(sizeOf(x, "tax"), 0);
});

test("the sooner shares pass one year, the bigger the box", () => {
  const tax = report([buy("OLD", "2024-01-05", 10, 100), buy("SOON", "2026-01-07", 10, 100), buy("SOON", "2024-01-05", 5, 100), buy("LATE", "2026-11-02", 10, 100)]);
  const by = Object.fromEntries(readLosses(["OLD", "SOON", "LATE"].map((s) => line(s, 15, 100, 50)), tax, null, today).map((x) => [x.s, x]));
  assert.equal(by.OLD.year, null);
  assert.deepEqual(by.SOON.year, { day: "2027-01-08", days: 11, shares: 10, all: false });
  assert.equal(by.LATE.year.all, true);
  assert.ok(sizeOf(by.SOON, "year") > sizeOf(by.LATE, "year") && sizeOf(by.LATE, "year") > 0);
});

test("selling half counts the oldest shares first, with the tax of those", () => {
  const [x] = readLosses([line("ZZZ", 20, 90, 50)], report([buy("ZZZ", "2026-03-02", 10, 100), buy("ZZZ", "2026-05-04", 10, 80)]), me, today);
  near(x.half.lost, 500); near(x.half.tax, 500 * 0.22); near(x.lost, 800); near(x.tax, 800 * 0.22);
});

test("without purchase days half is half of the loss, and its tax is unknown", () => {
  const [x] = readLosses([line("ZZZ", 10, 100, 50)], null, me, today);
  near(x.half.lost, 250); assert.equal(x.half.tax, null);
});

test("shares bought in the last 30 days and kept leave the tax of half open", () => {
  const [x] = readLosses([line("ZZZ", 20, 90, 50)], report([buy("ZZZ", "2026-03-02", 10, 100), buy("ZZZ", "2026-12-20", 10, 80)]), me, today);
  near(x.half.lost, 500); assert.equal(x.half.tax, null); assert.ok(x.tax > 0);
});
