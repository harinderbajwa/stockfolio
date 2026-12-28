import assert from "node:assert/strict";
import test from "node:test";
import { alike, byMonth, nextPay, DIVIDEND_TEST, groupOf, readPay, signsOf } from "../src/lib/chart-rules/dividend.js";

// Made-up payments: every three months, from `from` on.
const every = (amounts, from = "2023-03-10", months = 3) => amounts.map((v, i) => { const d = new Date(`${from}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + i * months); return [d.toISOString().slice(0, 10), v]; });
const today = "2027-01-05";
const steady = every(Array(16).fill(0.5)); // to December 2026

test("a steady payer", () => {
  const p = readPay(steady, today);
  assert.deepEqual([p.yearly, p.times, p.last, p.was, p.up, p.varies, p.extra], [2, 4, 0.5, null, 0, false, false]);
});

test("a one-off is left out, and does not look like a cut later", () => {
  const p = readPay([...steady, ["2026-10-20", 3]].sort(), today);
  assert.deepEqual([p.yearly, p.times, p.extra, p.was], [2, 4, true, null]);
});

test("after a cut only today's rate counts, and the cut is a sign for three years", () => {
  const p = readPay(every([...Array(14).fill(0.5), 0.2, 0.2]), today);
  assert.equal(p.yearly, 0.8);
  assert.equal(p.was, "2026-09-10");
  assert.ok(p.up < -0.5);
  assert.equal(readPay(every([...Array(6).fill(0.5), ...Array(14).fill(0.4)], "2022-03-10"), today).was, null); // cut in September 2023
});

test("a raise counts from the payments made", () => {
  const p = readPay(every([...Array(15).fill(0.5), 0.6]), today);
  assert.ok(Math.abs(p.yearly - 2.1) < 1e-9 && Math.abs(p.up - 0.2) < 1e-9);
});

test("one that stopped, or never paid, is not a payer", () => {
  assert.equal(readPay(steady.slice(0, 13), today), null);
  assert.equal(readPay([], today), null);
});

test("monthly and twice a year", () => {
  assert.equal(readPay(every(Array(24).fill(0.1), "2025-01-15", 1), today).times, 12);
  assert.equal(readPay(every([0.3, 0.5, 0.3, 0.5, 0.3, 0.5], "2024-04-10", 6), today).yearly, 0.8);
});

test("the signs, and what can't be told is not a sign", () => {
  const p = readPay(steady, today), ids = (x) => { const r = signsOf(p, x); return [r.yes.map((s) => s.id), r.unknown.map((s) => s.id)]; };
  assert.deepEqual(ids({ price: 100, shares: 10, profit: 100, free: 50 }), [[], []]);
  assert.deepEqual(ids({ price: 30, shares: 10, profit: 15, free: 10 }), [["profit", "cash", "high"], []]);
  assert.deepEqual(ids({ price: null, shares: null, profit: 100, free: 50 }), [[], ["profit", "cash", "high"]]);
  assert.deepEqual(ids({ price: 100, shares: null, profit: -5, free: null }), [["profit"], ["cash"]]);
});

test("the odds are for ordinary companies only", () => {
  assert.equal(groupOf({ usual: false, signs: [] }), null);
  assert.equal(groupOf({ usual: true, signs: ["profit", "cash", "high", "before"] }), 3);
  DIVIDEND_TEST.odds.forEach((o, i) => assert.equal(o, `1 in ${Math.round(100 / DIVIDEND_TEST.cut[i])}`));
});

test("the months add up to the yearly amount", () => {
  const p = readPay(every([...Array(14).fill(0.5), 0.2, 0.2]), today), year = byMonth(p);
  assert.deepEqual(year.flatMap((v, i) => (v ? [i + 1] : [])), [3, 6, 9, 12]);
  assert.ok(Math.abs(year.reduce((t, v) => t + v, 0) - p.yearly) < 1e-9);
});

test("one payment a year that jumps about counts as varying, a steady one does not", () => {
  const yearly = (list) => list.map((v, i) => [`${2027 - list.length + i}-09-02`, v]);
  assert.equal(readPay(yearly([35, 75, 90]), today).varies, true);
  assert.equal(readPay(yearly([1, 1.1, 1.2]), today).varies, false);
});

test("the next payment is due about when it came a year ago, at the last amount", () => {
  const quarterly = readPay(["03", "06", "09", "12"].flatMap((m) => [2025, 2026].map((y) => [`${y}-${m}-10`, y === 2026 && m === "12" ? 0.55 : 0.5])).sort(), today);
  assert.deepEqual(nextPay(quarterly), { day: "2027-03-09", amount: 0.55 });
  assert.equal(nextPay(readPay([["2024-09-02", 35], ["2025-09-02", 75], ["2026-09-02", 90]], today)), null);
});

test("a dividend raised many times over is not taken for one-offs", () => {
  const p = readPay([["2025-09-11", 0.01], ["2025-12-04", 0.01], ["2026-03-11", 0.01], ["2026-06-04", 0.25], ["2026-09-10", 0.25], ["2026-12-02", 0.25]], today);
  assert.deepEqual([p.pays.length, p.last, p.lastDay, p.extra], [4, 0.25, "2026-12-02", false]);
  assert.equal(nextPay(p).day, "2027-03-10");
});

test("alike: same industry, about as bumpy, and those that pay less too", () => {
  const stock = (s, about, ride, yearly) => ({ s, about, ride, usual: true, signs: [], pay: { yearly }, price: 100 });
  const a = stock("A", "Chips", 1, 3), list = [a, stock("B", "Chips", 2, 1), stock("C", "Chips", 3, 9), stock("D", "Energy", 1, 3), stock("E", "Chips", null, 3), stock("F", "Chips", 0, 5)];
  assert.deepEqual(alike(a, list).map((x) => x.s), ["A", "B", "F"]);
  assert.equal(alike(stock("G", "", 1, 3), list), null);
  assert.equal(alike(stock("H", "Chips", null, 3), list), null);
});
