import assert from "node:assert/strict";
import test from "node:test";
import { QUARTER, readBreadth, sayBreadth } from "../src/lib/chart-rules/breadth.js";

const DAYS = Array.from({ length: 80 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
/** The same small rise each day, then the last day's move. */
const line = (last, days = DAYS) => {
  const prices = days.map((_, i) => 100 + i * 0.1);
  prices[prices.length - 1] = prices.at(-2) * (1 + last);
  return { day: days.at(-1), days, prices };
};
const many = (up, down, same = 0) => [...Array(up).fill(0.01), ...Array(down).fill(-0.01), ...Array(same).fill(0)].map((m) => line(m));

test("counts the stocks that rose and fell on the day and over three months", () => {
  const b = readBreadth(many(60, 30, 10), line(0.005), 100);
  assert.deepEqual([b.today.up, b.today.down, b.today.of], [60, 30, 100]);
  assert.equal(b.quarter.up, 100);
  assert.ok(Math.abs(b.quarter.move - (line(0.005).prices.at(-1) / line(0).prices[79 - QUARTER] - 1)) < 1e-9);
  assert.deepEqual(b.against, { days: 0, of: 60 });
  assert.equal(sayBreadth(b).title, "Most stocks rose");
});

test("says when a few giants carried the market", () => {
  const said = sayBreadth(readBreadth(many(30, 70), line(0.004), 100));
  assert.equal(said.title, "The market rose, but most stocks fell");
  assert.match(said.day, /rose 0\.4%.*0 of the 60 trading days/);
  assert.equal(sayBreadth(readBreadth(many(70, 30), line(-0.004), 100)).title, "The market fell, but most stocks rose");
});

test("three months can point the other way too", () => {
  const today = { up: 440, down: 60, of: 500, move: 0.007 }, against = { days: 0, of: 60 }, say = (up, move) => sayBreadth({ today, against, quarter: { up, down: 500 - up, of: 500, move } }).quarter;
  assert.equal(say(315, -0.04), "Over three months, the S&P 500 fell 4.0%, yet 315 of 500 stocks are higher.");
  assert.equal(say(180, 0.04), "Over three months, the S&P 500 rose 4.0%, but only 180 of 500 stocks are higher.");
  assert.equal(say(315, 0.04), "Over three months, the S&P 500 rose 4.0%, and 315 of 500 stocks are higher.");
});

test("a market that hardly moved is never called opposite", () => {
  assert.equal(sayBreadth(readBreadth(many(30, 70), line(0.0001), 100)).title, "Most stocks fell");
  assert.equal(sayBreadth(readBreadth(many(50, 50), line(0.01), 100)).title, "About half the stocks rose");
  assert.equal(sayBreadth(readBreadth(many(10, 90), line(-0.01), 100)).title, "Almost all stocks fell");
});

test("says nothing with too few prices, and leaves out stocks without a price of that day", () => {
  assert.equal(readBreadth(many(50, 30), line(0.01), 100), null);
  const old = line(0.01, DAYS.slice(0, -1));
  assert.equal(readBreadth([...many(60, 32), ...Array(8).fill(old)], line(0.01), 100).today.of, 92);
  const short = DAYS.slice(-10);
  assert.equal(readBreadth(Array(100).fill(line(0.01, short)), line(0.01, short), 100).quarter, null);
});
