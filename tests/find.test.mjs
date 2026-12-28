import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { answersOf, catchesOf, EVERY, GROWTH_TEST, namesOf, pick, priceOf, QUESTIONS, salesInDoubt, shareOf, WANTS } from "../src/lib/chart-rules/find.js";

const bit = (id) => QUESTIONS.find((q) => q.id === id).bit;
const today = "2027-01-10";
// A made-up company.
const rating = (x = {}) => ({ asOf: "2026-12-23", kind: "standard", letter: "B", factors: [{ name: "Valuation", score: 70 }], ...x });
const figures = (x = {}) => ({ sales: 120e9, salesBefore: 100e9, quarter: 31e9, quarterBefore: 26e9, profit: 5, cash: 30, debt: 20, lender: false, ...x });
const facts = (x = {}) => ({ ride: 1, rating: rating(), figures: figures(), ...x });

test("a company can have every answer, or none", () => {
  assert.deepEqual([answersOf(facts(), today).yes, answersOf(facts(), today).known], [EVERY, EVERY]);
  const no = answersOf(facts({ ride: 2, rating: rating({ letter: "C", factors: [{ name: "Valuation", score: 40 }] }), figures: figures({ sales: 105e9, profit: -1, debt: 90 }) }), today);
  assert.deepEqual([no.yes, no.known], [0, EVERY]);
});

test("what we can't tell is not a no", () => {
  const x = answersOf(facts({ ride: null, figures: figures({ salesBefore: null, cash: null, profit: null }) }), today);
  assert.equal(x.known, bit("strong") | bit("price"));
  assert.equal(answersOf({ ride: null, rating: null, figures: null }, today).known, 0);
  assert.equal(answersOf(facts(), "2027-08-01").known, bit("calm")); // the reports are too old
  const bank = answersOf(facts({ rating: rating({ kind: "bank", letter: undefined, factors: undefined }), figures: figures({ lender: true }) }), today);
  assert.equal(bank.known & (bit("strong") | bit("cash") | bit("price")), 0);
});

test("sales that contradict themselves are not used", () => {
  const year = figures({ sales: 182e9, quarter: 27e9, quarterBefore: 25.5e9 }); // a year filed as one quarter
  const quarter = figures({ sales: 60e9, quarter: 38e9, quarterBefore: 25e9 }); // a quarter filed as a year
  for (const f of [year, quarter, figures({ sales: 15e6 })]) {
    assert.equal(salesInDoubt(f), true);
    assert.equal(answersOf(facts({ figures: f }), today).known, bit("calm") | bit("profit") | bit("cash"));
  }
  assert.equal(salesInDoubt(figures()), false);
  assert.equal(salesInDoubt(figures({ sales: 290e9, quarter: 110e9, quarterBefore: 23e9 })), false); // growing fast in both
});

test("a list needs a yes to every question, and says how many we could not tell", () => {
  const s = (name, yes, known = EVERY) => ({ s: name, name, yes, known });
  const all = [s("A", 3), s("B", 1), s("C", 1, 1), s("D", 0)];
  assert.deepEqual(pick(all, 3).list.map((x) => x.s), ["A"]);
  assert.equal(pick(all, 3).unknown, 1);
  assert.equal(pick(all, 0).list.length, 4);
  assert.equal(namesOf(bit("calm") | bit("growing")), "A calm ride and growing sales");
});

test("questions have their own bit, and the growth figure is what the data says", () => {
  assert.equal(new Set(QUESTIONS.map((q) => q.bit)).size, QUESTIONS.length);
  const rows = JSON.parse(readFileSync(new URL("../data/growth-odds.json", import.meta.url))).years["1"];
  const again = (from) => { const r = Object.entries(rows).filter(([k]) => k.length === 1 && k >= from).map(([, x]) => x); return Math.round(r.reduce((t, x) => t + x.share[10] * x.cases, 0) / r.reduce((t, x) => t + x.cases, 0) / 10); };
  assert.deepEqual([again("3"), again("0")], [GROWTH_TEST.again, GROWTH_TEST.all]);
});

test("every want has its cost, and every stock its catches", () => {
  const s = (yes, known = EVERY) => ({ s: "X", name: "X", yes, known });
  const [calm, growing, price, strong] = ["calm", "growing", "price", "strong"].map(bit);
  assert.deepEqual(WANTS.map((q) => q.bit), [calm, growing, price, strong]);
  assert.deepEqual(catchesOf(s(EVERY & ~calm)).map((q) => q.id), ["calm"]);
  assert.deepEqual(catchesOf(s(calm, calm | price)).map((q) => q.id), ["price"]); // what we can't tell is not a catch
  // of four growing stocks one is calm, and all are strong; of the four others all are calm
  const all = [s(growing | strong | calm), s(growing | strong), s(growing | strong), s(growing | strong), ...Array(4).fill(s(calm | strong))];
  const cost = priceOf(all, growing);
  assert.deepEqual([cost.q.id, cost.here, cost.all], ["calm", 25, 63]);
  assert.equal(priceOf([s(EVERY)], growing), null);
  assert.equal(shareOf([s(0, 0)], calm), null);
});
