import assert from "node:assert/strict";
import test from "node:test";
import { RESEARCH_VERSION, researchKey, researchOf } from "../src/lib/chart-rules/research.js";

// Made-up prices: they go up and down in waves around a rise or a fall.
const days = [];
for (let d = Date.UTC(2023, 0, 2); days.length < 900; d += 86_400_000) if (![0, 6].includes(new Date(d).getUTCDay())) days.push(new Date(d).toISOString().slice(0, 10));
const daily = (drift) => days.map((t, i) => { const c = 100 * Math.exp(drift * i + 0.08 * Math.sin(i / 9) + 0.01 * Math.sin(i * 2.7)); return { t, o: c * 0.998, h: c * 1.006, l: c * 0.993, c, v: 1e6 }; });
const last = days.at(-1), src = (drift) => ({ "1d": daily(drift), "1h": [], "15m": [], "5m": [] });
const figures = { sales: 9e9, salesBefore: 8e9, quarter: 2.4e9, quarterBefore: 2e9, profit: -5e8, cash: 1e9, debt: 3e9, shares: 1e8, bought: null, lender: false, usual: true, end: days.at(-60), filed: days.at(-30), asOf: days.at(-30) };
const rating = { kind: "standard", letter: "D", place: 22, asOf: days.at(-20), end: days.at(-60), factors: ["Growth", "Profitability", "Strength", "Quality", "Valuation"].map((name) => ({ name, score: 25, ratios: [] })) };
const reports = { past: [250, 190, 130, 70, 40].map((n) => days.at(-n)), next: "2026-08-20" };
const company = () => ({
  symbol: "MADE", name: "Made Up Inc", src: src(0.0009), market: daily(0.0003), fundItself: false, group: { name: "chip makers", fund: "SOXX", tested: true }, fund: daily(0.0005),
  cik: "0000000001", figures, newer: null, report: { s: "MADE", name: "Made Up", day: days.at(-40), when: "after", actual: 1.2, expected: 1 }, filings: null, rating, reports,
});

test("a record holds every time frame, the company and its sources", () => {
  const r = researchOf(company());
  assert.deepEqual(Object.keys(r.times), ["day", "short", "medium", "long"]);
  for (const t of Object.values(r.times)) assert.deepEqual(t.points.map((p) => p.id), ["trend", "fall", "range"]);
  assert.deepEqual(r.company.map((p) => p.id), ["company", "report"]);
  assert.match(r.company[0].text, /We rate it D/);
  assert.ok(r.sources.length >= 4 && r.sources.every((s) => s.url.startsWith("https://")));
  assert.equal(r.sources.find((s) => s.url.includes("/history/")).at, last);
});
test("the same data gives the same record, and it survives being saved", () => {
  const a = researchOf(company());
  assert.deepEqual(a, researchOf(company()));
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
});
test("anything about a member is ignored", () => {
  const own = { pos: { owns: true, shares: 12345, paid: 77.77 }, shares: 12345, paid: 77.77, user: "somebody", age: 71 };
  assert.deepEqual(researchOf({ ...company(), ...own }), researchOf(company()));
});
test("a fund has no company, and a stock without a rating or figures still gets a record", () => {
  assert.deepEqual(researchOf({ ...company(), symbol: "SPY", fundItself: true, group: null, fund: null, cik: null, figures: null, report: null, rating: null, reports: null }).company, []);
  assert.deepEqual(researchOf({ ...company(), cik: null, figures: null, report: null, rating: null }).company.map((p) => p.state), ["unknown", "unknown"]);
});
test("a new record is due when the direction, the letter, a report or our rules change", () => {
  const x = { src: src(0.0009), letter: "D", report: "2026-05-01" }, key = researchKey(x);
  assert.equal(researchKey({ ...x }), key);
  assert.ok(key.startsWith(`${RESEARCH_VERSION} `));
  assert.notEqual(researchKey({ ...x, letter: "C" }), key);
  assert.notEqual(researchKey({ ...x, report: "2026-08-01" }), key);
  assert.notEqual(researchKey({ ...x, src: src(-0.002) }), key);
});
