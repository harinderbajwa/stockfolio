import assert from "node:assert/strict";
import test from "node:test";
import { asMarket, compareDrop } from "../src/lib/chart-rules/decide.js";

const days = (from, list) => list.map((c, i) => ({ t: `2026-01-${String(from + i).padStart(2, "0")}`, c }));
const stock = days(5, [90, 100, 95, 85, 80]), market = days(5, [198, 200, 198, 194, 190]);

test("the market line starts at the high and ends at the market's own move", () => {
  const drop = compareDrop(stock, market, "medium"), line = asMarket(stock, stock, market, drop);
  assert.equal(drop.since, "2026-01-06");
  assert.deepEqual(line.map((p) => +p.v.toFixed(2)), [100, 99, 97, 95]);
  assert.deepEqual(line.map((p) => p.at), [0.4, 0.6, 0.8, 1]);
  assert.equal(line.at(-1).v / 100 - 1, drop.market);
});

test("several prices a day count once, and a high before the picture starts still works", () => {
  const drop = compareDrop(stock, market, "medium"), twice = stock.slice(2).flatMap((b) => [b, b]), line = asMarket(twice, stock, market, drop);
  assert.deepEqual(line.map((p) => +p.v.toFixed(2)), [99, 97, 95]);
  assert.deepEqual(asMarket(stock, stock, [], drop), []);
});
