import assert from "node:assert/strict";
import { test } from "node:test";
import { belowHigh, clash, firstFall, trueNow, waiting } from "../src/lib/watching.mjs";

const day = (i) => new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10), rows = (list) => list.map((c, i) => ({ t: day(i), c }));
const today = "2026-06-01";

test("each thing is true or not at the edge the words name", () => {
  assert.equal(trueNow("below", "90", { price: 89.99, today }), true);
  assert.equal(trueNow("below", "90", { price: 90, today }), false);
  assert.equal(trueNow("above", "90", { price: 90, today }), false);
  assert.equal(trueNow("sales", "5", { sales: 5, today }), false);
  assert.equal(trueNow("grows", "5", { sales: 5, today }), true);
  assert.equal(trueNow("grows", "-3", { sales: -2, today }), true);
  assert.equal(trueNow("market", "10", { market: 10, today }), true);
  assert.equal(trueNow("letter", "C", { letter: "D", today }), true);
  assert.equal(trueNow("letter", "C", { letter: "B", today }), false);
  assert.equal(trueNow("date", today, { today }), true);
  assert.equal(trueNow("date", "2026-06-02", { today }), false);
});

test("a missing number is unknown, never false or true", () => {
  for (const kind of ["below", "above", "sales", "grows", "market", "letter", "boss", "ask"]) assert.equal(trueNow(kind, "5", { today }), null, kind);
  assert.equal(trueNow("market", "5", { market: 0, today }), false);
});

test("the fall is measured from the highest close of one year", () => {
  assert.equal(belowHigh([]), null);
  assert.equal(belowHigh(null), null);
  assert.equal(belowHigh(rows([80, 100, 90])), 10);
  assert.equal(belowHigh(rows([200, ...Array(252).fill(100)])), 0);
});

test("the first fall counts only from the day it was set", () => {
  const r = rows([100, 85, 100, 95, 88, 80]);
  assert.deepEqual(firstFall(r, 10, () => true), { t: day(1), fall: 15 });
  assert.equal(firstFall(r, 10, (t) => t > day(1)).t, day(4));
  assert.equal(firstFall(r, 30, () => true), null);
});

test("things that can never be true together are named", () => {
  const w = (kind, value) => ({ kind, value });
  assert.match(clash([w("below", "90"), w("above", "95")]), /prices/);
  assert.equal(clash([w("below", "95"), w("above", "90")]), "");
  assert.match(clash([w("sales", "5"), w("grows", "10")]), /sales/);
  assert.equal(clash([w("below", "90"), w("grows", "10")]), "");
});

test("a plan that told them once waits again only after a change", () => {
  assert.equal(waiting([{ hit_at: "x" }, { hit_at: "x" }]), false);
  assert.equal(waiting([{ hit_at: "x" }, { hit_at: null }]), true);
});
