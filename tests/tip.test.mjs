import assert from "node:assert/strict";
import test from "node:test";
import { odds, promised, reached, readTip, TIMES } from "../src/lib/chart-rules/tip.js";

// Made-up prices, by trading day.
const day = (n) => new Date(Date.UTC(2023, 0, 2) + n * 86_400_000).toISOString().slice(0, 10);
const prices = (count, { v = 1e7, end = 0 } = {}) => Array.from({ length: count }, (_, i) => ({ t: day(i), c: 100 * Math.exp(0.012 * ((i % 4) - 1.5) + (i >= count - 21 ? end * (i - count + 22) / 21 : 0)), v }));
const today = day(600), all = { priced: 200, rose: 121, beat: 84 };
const tip = (x = {}) => { const daily = x.daily ?? prices(600); return readTip({ daily, price: daily.at(-1).c, today, fund: false, reports: { past: [], next: day(606) }, rating: null, similar: all, ...x }); };
const card = (r, id) => r.cards.find((c) => c.id === id);

test("a price further away, or with less time, is reached less often", () => {
  for (const { days } of TIMES) for (const side of [1, -1]) {
    const row = [0, 0.02, 0.05, 0.1, 0.3, 0.6, 2].map((far) => reached(100, 100 * Math.exp(side * far), 0.02, days));
    assert.equal(row[0], 100);
    row.forEach((v, i) => assert.ok(v >= 0 && v <= 100 && (!i || v <= row[i - 1]), `${days} ${side} ${row}`));
  }
  const over = TIMES.map(({ days }) => reached(100, 130, 0.02, days));
  assert.deepEqual(over, [...over].sort((a, b) => a - b));
});

test("odds in words", () => {
  assert.equal(odds(28), "About 3 in 10");
  assert.equal(odds(7), "About 1 in 14");
  assert.equal(odds(0.4), "Fewer than 1 in 100");
  assert.equal(odds(97), "Nearly always");
});

test("the promised price: with one, without one, at today's price, too new", () => {
  const { now } = tip(), far = promised(now, now.price * 2, 21);
  assert.equal(far.big, "Fewer than 1 in 100");
  assert.equal(far.state, "look");
  assert.match(promised(now, null, 63).big, /^\$\d+\.\d\d to \$\d+\.\d\d$/);
  assert.equal(promised(now, now.price, 63).big, "It is there now");
  assert.equal(promised(tip({ daily: prices(100) }).now, 150, 63).state, "unknown");
});

test("what stands out: a big month, thin trading, a report soon", () => {
  const calm = tip();
  assert.equal(card(calm, "month").state, null);
  assert.equal(card(calm, "traded").state, "good");
  assert.equal(card(calm, "report").big, "In 6 days");
  assert.equal(card(tip({ daily: prices(600, { end: 0.6 }) }), "month").state, "look");
  assert.equal(card(tip({ daily: prices(600, { v: 1000 }) }), "traded").state, "look");
  assert.equal(card(calm, "similar").big, "4 in 10 beat the market");
});

test("what is missing is said, and a fund has no company behind it", () => {
  const lost = tip({ reports: undefined, rating: undefined, similar: undefined });
  for (const id of ["report", "company", "similar"]) assert.equal(card(lost, id).big, "Not loaded");
  assert.deepEqual(tip({ fund: true }).cards.map((c) => c.id), ["month", "traded", "bumpy"]);
  for (const c of tip({ daily: prices(12) }).cards.filter((c) => ["month", "traded", "bumpy"].includes(c.id))) assert.equal(c.state, "unknown");
});
