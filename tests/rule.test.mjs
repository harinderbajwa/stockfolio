import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { acrossAll, BUYS, compare, FALLS, GAINS, isHolding, placeOf, runRule, SPANS, withDividends } from "../src/lib/chart-rules/rule.js";

const rule = (buy, fall = "none", gain = 0) => ({ buy: BUYS.findIndex((b) => b.id === buy), fall: FALLS.findIndex((f) => f.id === fall), gain: GAINS.indexOf(gain) });
/** A flat year at 100 and then these closes, one a day. */
const prices = (closes, dividends = []) => {
  const all = [...Array(252).fill(100), ...closes];
  return withDividends({ closes: all, days: all.map((_, i) => new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10)), dividends });
};
const near = (a, b, by = 15) => assert.ok(Math.abs(a - b) < by, `${a} is not near ${b}`);

test("right away and never sold is holding", () => {
  const r = runRule(rule("now"), prices([110, 120, 150]), 3);
  assert.ok(isHolding(rule("now")));
  assert.equal(r.rule, r.hold);
  near(r.hold, 15000 * 0.999, 1);
  assert.equal(r.inside, 1);
});

test("a signal at the close is traded at the next close", () => {
  // down 4% to 96, bought at 95 the next day, at 101 up more than 5%, sold at 102 the day after
  const p = prices([96, 95, 98, 101, 102, 103, 103]), r = runRule(rule("day3", "s5", 5), p, 7);
  assert.deepEqual(r.trades.map((t) => [p.closes[t.from], p.closes[t.to], t.why, t.end]), [[95, 102, "Down 3% in a day", "Up 5%"]]);
  near(r.rule, 10000 * (102 / 95) * 0.999 ** 2);
});

test("a loss ends it too, and the reason to buy has to be new", () => {
  // 10% below the high all along after the sale, so it doesn't buy again
  const p = prices([88, 88, 78, 77, 76, 76, 76, 76]), r = runRule(rule("fall10", "s10"), p, 8);
  assert.deepEqual(r.trades.map((t) => [p.closes[t.from], p.closes[t.to], t.end]), [[88, 77, "Down 10%"]]);
});

test("a purchase that is still held has no end", () => {
  const r = runRule(rule("high"), prices([101, 102, 103, 104]), 4);
  assert.equal(r.trades.length, 1);
  assert.equal(r.trades[0].end, null);
});

test("dividends count, and waiting money earns interest", () => {
  const p = prices([100, 100, 100], [["2020-09-10", 2]]);
  near(runRule(rule("now"), p, 3).hold, 10200 * 0.999, 1);
  const idle = runRule(rule("fall30"), prices(Array(365).fill(100)), 365);
  assert.equal(idle.trades.length, 0);
  assert.ok(idle.rule > 10000 && idle.rule < 10050);
});

test("too few prices give no answer", () => assert.equal(runRule(rule("now"), prices([1, 2]), 252), null));

test("each month a twelfth", () => {
  const r = runRule(rule("monthly"), prices(Array(260).fill(100)), 260);
  assert.equal(r.trades.length, 12);
  near(r.rule, 9990, 20);
});

test("the results of all companies fit the rules on the page", () => {
  const all = JSON.parse(readFileSync(new URL("../data/rule-results.json", import.meta.url)));
  for (const { id } of SPANS) {
    const span = all[id];
    assert.equal(span.rules.length, BUYS.length * FALLS.length * GAINS.length);
    assert.equal(acrossAll(rule("now"), span).rule, span.hold[0]);
    // said on the page: no rule beat holding by more than 1%
    assert.ok(span.rules.every((r) => r[0] <= span.hold[0] * 1.01));
    // the longer a fall is waited for, the less often it trades
    assert.ok(span.rules[placeOf(rule("fall10"))][3] > span.rules[placeOf(rule("fall30"))][3]);
  }
  assert.equal(compare(101, 100), 0);
  assert.equal(compare(90, 100), -1);
});
