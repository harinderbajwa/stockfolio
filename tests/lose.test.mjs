import assert from "node:assert/strict";
import test from "node:test";
import { amountOf, lossOf, LOSE_TEST, spanFor, worstFall } from "../src/lib/chart-rules/lose.js";
import { readOutlook, SPANS } from "../src/lib/chart-rules/outlook.js";

const days = (closes) => closes.map((c, i) => ({ t: new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10), c }));

test("the worst fall goes from a high to a later low", () => {
  assert.deepEqual(worstFall(days([100, 50, 120, 90, 48, 130, 100])), { part: 0.6, from: "2025-01-03", to: "2025-01-05" });
  assert.equal(worstFall(days([1, 2, 3])), null);
});

test("amounts are read as typed, and nothing else is", () => {
  assert.deepEqual(["1,000", "$2,500", " 40 ", "1.50"].map(amountOf), [1000, 2500, 40, 1.5]);
  for (const t of ["", "0", "-5", "abc", "1e9", "999999999", "."]) assert.equal(amountOf(t), null, t);
});

test("a loss is rounded, and never more than the amount", () => {
  assert.deepEqual([lossOf(1000, 0.1284), lossOf(10000, 0.1284), lossOf(3, 0.13), lossOf(1000, 0.999), lossOf(1000, 0)], [130, 1300, 0, 1000, 0]);
});

test("every time frame has a range and a measured share", () => {
  const daily = days(Array.from({ length: 400 }, (_, i) => 100 * Math.exp(0.02 * Math.sin(i * 1.7))));
  for (const role of Object.keys(SPANS)) {
    const o = readOutlook(spanFor(role), daily, 100, null);
    assert.ok(LOSE_TEST[o.days], role);
    assert.ok(o.low < 100);
  }
});
