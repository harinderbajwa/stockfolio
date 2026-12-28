import assert from "node:assert/strict";
import test from "node:test";
import { countdown, lastDay, readTaxDates, trapped, yearOn } from "../src/lib/tax-dates.mjs";

const TODAY = "2026-12-28";
const piece = (from, to, shares, paid, got = null, more = {}) => ({ symbol: "AAA", from, to, on: to ?? "2026-12-01", shares, paid, got, auto: false, ...more });
const account = (pieces, more = {}) => ({ name: "Individual", ira: false, pieces, splits: [], ...more });
const read = (pieces, ...others) => readTaxDates([account(pieces), ...others], TODAY);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

test("a year is counted from the day after the purchase", () => {
  assert.equal(yearOn("2026-01-05"), "2027-01-06");
  assert.equal(yearOn("2025-11-30"), "2026-12-01"); // the last day of a month
  assert.equal(yearOn("2027-02-28"), "2028-03-01"); // also before a leap year
  assert.equal(yearOn("2028-02-28"), "2029-03-01");
  assert.equal(yearOn("2028-02-29"), "2029-03-01");
  assert.equal(yearOn("2025-12-31"), "2027-01-01");
});

test("the IRS examples: all, some, and more than enough bought back", () => {
  const all = read([piece("2025-01-10", "2026-06-10", 100, 10, 7), piece("2026-06-20", null, 100, 8)]);
  near(all.years[2026].blocked, 300); near(all.years[2026].losses, 0); near(all.lots[0].paid, 11);
  const some = read([piece("2025-01-10", "2026-06-10", 100, 10, 7), piece("2026-06-20", null, 75, 8)]);
  near(some.years[2026].blocked, 225); near(some.years[2026].losses, 75);
  const extra = read([piece("2025-01-10", "2026-06-10", 100, 10, 7), piece("2026-06-20", null, 200, 8)]);
  near(extra.years[2026].blocked, 300);
  assert.deepEqual(extra.lots.map((l) => [l.shares, l.paid]), [[100, 11], [100, 8]]);
});

test("30 days before and after count, day 31 does not", () => {
  const sold = piece("2025-01-10", "2026-06-10", 10, 10, 7);
  for (const [day, blocked] of [["2026-05-10", 0], ["2026-05-11", 30], ["2026-07-10", 30], ["2026-07-11", 0]])
    near(read([sold, piece(day, null, 10, 8)]).years[2026].blocked, blocked);
});

test("a gain is never blocked, and selling all that was just bought is not buying back", () => {
  const gain = read([piece("2025-01-10", "2026-06-10", 10, 7, 10), piece("2026-06-20", null, 10, 8)]);
  near(gain.years[2026].gains, 30); near(gain.years[2026].blocked, 0);
  const both = read([piece("2025-01-10", "2026-06-10", 10, 10, 7), piece("2026-06-01", "2026-06-10", 10, 8, 7)]);
  near(both.years[2026].losses, 40); near(both.years[2026].blocked, 0);
});

test("a blocked loss comes back when the new shares are sold, with the time held", () => {
  const r = read([piece("2025-01-10", "2026-03-10", 10, 10, 7), piece("2026-03-20", "2026-08-10", 10, 8, 9)]);
  near(r.years[2026].blocked, 0); near(r.blocked[0].later, 0); near(r.years[2026].losses, 20); near(r.years[2026].gains, 0); // cost 11, sold at 9
  const next = readTaxDates([account([piece("2025-01-10", "2025-12-10", 10, 10, 7), piece("2025-12-20", "2026-08-10", 10, 8, 9)])], TODAY);
  near(next.years[2025].blocked, 30); near(next.years[2026].losses, 20); // the first year stays as it was
  const held = read([piece("2025-12-01", "2026-06-01", 10, 10, 7), piece("2026-06-10", null, 10, 8)]);
  assert.equal(held.lots[0].year, "2026-12-11"); // 182 days before June 10 is Dec 10
});

test("a year is split into shares held up to a year and for longer", () => {
  const y = read([piece("2025-06-10", "2026-06-10", 10, 5, 9), piece("2025-06-09", "2026-06-10", 10, 5, 9), piece("2026-01-10", "2026-06-10", 10, 12, 9)]).years[2026];
  assert.deepEqual([y.short, y.long, y.gains, y.losses], [10, 40, 80, 30]);
});

test("one purchase blocks one loss only", () => {
  const r = read([piece("2025-01-10", "2026-06-10", 10, 10, 7), piece("2025-01-11", "2026-06-12", 10, 10, 7), piece("2026-06-20", null, 10, 8)]);
  near(r.years[2026].blocked, 30); near(r.years[2026].losses, 30);
});

test("a purchase in an IRA blocks the loss for good, and sales in an IRA do not count", () => {
  const ira = account([piece("2026-06-20", null, 10, 8, null, { auto: true }), piece("2025-01-01", "2026-02-01", 5, 10, 1)], { name: "Roth IRA", ira: true });
  const r = read([piece("2025-01-10", "2026-06-10", 10, 10, 7)], ira);
  near(r.blocked[0].gone, 30); near(r.blocked[0].later, 0); near(r.years[2026].losses, 0);
  assert.deepEqual(r.blocked[0].by, [{ day: "2026-06-20", auto: true, account: "Roth IRA", ira: true }]);
  assert.equal(r.lots.length, 0);
});

test("shares are compared across a split", () => {
  const r = readTaxDates([account([piece("2025-01-10", "2026-06-10", 10, 100, 70), piece("2026-06-20", null, 100, 8)], { splits: [{ symbol: "AAA", date: "2026-06-15", ratio: 10 }] })], TODAY);
  near(r.years[2026].blocked, 300); near(r.lots[0].paid, 11);
});

test("a loss from the last 30 days stays open until day 31", () => {
  const r = read([piece("2025-01-10", "2026-12-10", 10, 10, 7)]);
  assert.deepEqual(r.open, [{ s: "AAA", day: "2026-12-10", loss: 30, free: "2027-01-10" }]);
  assert.equal(read([piece("2025-01-10", "2026-11-28", 10, 10, 7)]).open.length, 1); // day 30 is today
  assert.equal(read([piece("2025-01-10", "2026-11-27", 10, 10, 7)]).open.length, 0);
});

test("shares that came without a price are named, not guessed", () => {
  const r = read([piece("2026-06-20", null, 10, null), piece("2025-01-10", "2026-06-10", 10, null, 7)]);
  assert.deepEqual([r.undated, r.years[2026].unknown, r.lots, r.recent], [["AAA"], ["AAA"], [], []]);
});

test("the countdown takes what is bought within 30 days together", () => {
  const { lots } = read([piece("2026-01-07", null, 5, 10), piece("2026-01-20", null, 2, 20), piece("2026-03-01", null, 1, 10), piece("2025-01-01", null, 9, 10), piece("2026-01-02", null, 1, 1, null, { symbol: "BBB" })]);
  assert.deepEqual(countdown(lots, TODAY), [
    { s: "BBB", day: "2027-01-03", to: "2027-01-03", days: 6, shares: 1, cost: 1, over: 0, all: 1 },
    { s: "AAA", day: "2027-01-08", to: "2027-01-21", days: 11, shares: 7, cost: 90, over: 9, all: 17 }]);
});

test("the last day of the year on the stock market", () => {
  assert.deepEqual([2026, 2027, 2028, 2023, 2022].map(lastDay), ["2026-12-31", "2027-12-31", "2028-12-29", "2023-12-29", "2022-12-30"]);
});

test("buying more after a fall shows what a sale of the older shares would do", () => {
  const r = read([piece("2025-01-10", null, 100, 100), piece("2026-12-20", null, 40, 70)]);
  const [t] = trapped(r, () => 70, TODAY);
  assert.deepEqual([t.s, t.shares, t.loss, t.free, t.ira], ["AAA", 40, 1200, "2027-01-20", false]);
  assert.equal(trapped(r, () => 110, TODAY).length, 0);
  assert.equal(trapped(r, () => null, TODAY).length, 0);
});
