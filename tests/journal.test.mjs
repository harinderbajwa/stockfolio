// The common answers in the journal (src/lib/assistant/choices.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";
import { BLANK, dayAfter, inOrder, monthsOn, QUESTIONS, reasonsFor, SIGNS, startedFrom, untouched } from "../src/lib/assistant/choices.mjs";

const ids = (what, owns) => reasonsFor(what, owns).map((r) => r.id);

test("the reasons fit what is asked about", () => {
  assert.ok(!ids("fund", true).includes("growth") && ids("fund", true).includes("spread"));
  assert.ok(!ids("coin", true).some((x) => ["growth", "dividend", "product", "job"].includes(x)));
  // nobody waits to get back to a price for a stock they do not own
  assert.ok(!ids("company", false).some((x) => ["back", "forgot", "job"].includes(x)));
  for (const what of ["company", "fund", "coin"]) for (const owns of [true, false]) assert.equal(new Set(ids(what, owns)).size, ids(what, owns).length);
});

test("the unflattering reasons are there too", () => {
  for (const id of ["tip", "back", "forgot"]) assert.ok(ids("company", true).includes(id), id);
});

test("a tap never writes over their own words", () => {
  const ours = reasonsFor("company", true).map((r) => r.text);
  assert.ok(untouched("", ours) && untouched(" ", ours) && untouched("Its sales are growing.", ours));
  assert.ok(!untouched("Its sales are growing. I count on 20% a year.", ours) && !untouched("Because", ours));
});

test("the next choices follow their own tap, and none is left out", () => {
  assert.equal(startedFrom("Its sales are growing. I count on 20% a year.").id, "growth");
  assert.equal(startedFrom("I just like it"), null);
  assert.equal(inOrder(QUESTIONS, "It pays a dividend.")[0].chip, "Dividend");
  assert.equal(inOrder(SIGNS, "Its sales are growing.")[0].kind, "sales");
  assert.deepEqual(inOrder(SIGNS, "Words of my own"), SIGNS);
  for (const why of ["", "It pays a dividend.", "The price looked low to me."]) assert.equal(inOrder(QUESTIONS, why).length, QUESTIONS.length);
});

test("we never fill in a number", () => {
  for (const x of [...reasonsFor("company", true), ...QUESTIONS]) assert.doesNotMatch(x.text, /\d/);
  assert.equal(QUESTIONS.filter((q) => q.text.includes("%")).every((q) => q.text.includes(`${BLANK}%`)), true);
});

test("dates", () => {
  assert.equal(monthsOn(3, new Date(2026, 10, 30)), "2027-02-28");
  assert.equal(monthsOn(12, new Date(2026, 11, 27)), "2027-12-27");
  assert.equal(monthsOn(6, new Date(2026, 7, 31)), "2027-02-28");
  assert.equal(dayAfter("2026-12-31"), "2027-01-01");
});
