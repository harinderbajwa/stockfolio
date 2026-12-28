import assert from "node:assert/strict";
import test from "node:test";
import { byMonth, DIVIDEND_TEST, groupOf, readPay, signsOf } from "../src/lib/chart-rules/dividend.js";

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
  DIVIDEND_TEST.odds.forEach((o, i) => assert.ok(Math.abs(100 / Number(o.split(" ").at(-1)) - DIVIDEND_TEST.cut[i]) < 1.1, o));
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
