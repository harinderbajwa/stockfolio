import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { KINDS, safeLabel, sideByWords, sizeOf, weightOf } from "../src/lib/chart-rules/sides.js";
import { TOPIC_IDS } from "../src/lib/chart-rules/stories.js";
import { apply, asked, A_CALL, inCalls, SCHEMA } from "../src/lib/news-ai/rules.mjs";

const now = 1_800_000_000, h = (title, ago = 100, publisher = "Reuters") => ({ title, publisher, url: `https://x.test/${encodeURIComponent(title)}`, at: now - ago });
const fresh = [h("Rival Bolt taken off blacklist"), h("Bolt no longer blacklisted, pressure for Acme", 50, "Stocktwits"), h("Ten stocks to own", 40)];
const event = (more = {}) => ({ company: "ACME", known: -1, kind: "rival", side: "bad", label: "Rival off blacklist", headlines: [0, 1], ...more });

test("the words of a headline: good, bad or no clear side", () => {
  for (const [t, side, topic] of [["Broker Adjusts Price Target on Acme to $69 From $44", "good"], ["Broker Adjusts Acme Price Target to $1,010 From $1,250", "bad"], ["Broker Adjusts Price Target on Expand Energy to $107 From $138", "bad"], ["Acme wins $134 million contract", "good"], ["Acme sued over kettles", "bad"], ["Acme agrees to buy Bolt after approval", "unclear", "deal"], ["Acme raises forecast but warns on costs", "unclear"], ["Bolt launch hits Acme, Dyne shares", "bad"], ["Acme names a chief executive", "unclear"]]) assert.equal(sideByWords(t, topic), side, t);
});

test("size comes from the kind of news and the outlets", () => {
  assert.equal(sizeOf(weightOf("rival", 5)), 3);
  assert.equal(sizeOf(weightOf("rival", 1)), 2);
  assert.equal(sizeOf(weightOf("product", 1)), 1);
  for (const id of TOPIC_IDS) assert.ok(KINDS[id], id);
});

test("a label is short, gives no advice and makes up no number", () => {
  assert.equal(safeLabel("rival off blacklist", "rival", []), "Rival off blacklist");
  assert.equal(safeLabel("Prices down 8%", "prices", ["NAND prices could fall 8%"]), "Prices down 8%");
  for (const bad of ["Prices down 9%", "Buy the dip", "A very long label that goes on", "one two three four five", "<b>x</b>", 7, null, ""]) assert.equal(safeLabel(bad, "prices", ["fall 8%"]), KINDS.prices[0], String(bad));
});

test("what the AI answers is put with what was known, and nothing else gets in", () => {
  const first = apply({ events: [event(), event({ company: "BOLT" }), event({ kind: "war" }), event({ side: "great" }), event({ headlines: [9] }), event({ headlines: [0] })] }, "ACME", [], fresh, now);
  assert.equal(first.length, 1); // a headline counts once, and each company and answer must be one we asked for
  assert.deepEqual([first[0].side, first[0].outlets, first[0].news.length], ["bad", ["Reuters", "Stocktwits"], 2]);
  const next = apply({ events: [event({ known: 0, side: "unclear", headlines: [0] })] }, "ACME", first, [h("Congress asks about Bolt", 5, "AP")], now);
  assert.deepEqual([next.length, next[0].side, next[0].news.length, next[0].label], [1, "bad", 3, "Rival off blacklist"]);
  assert.equal(first[0].news.length, 2); // what was kept is not changed in place
  assert.equal(apply("no", "ACME", first, fresh, now), null);
  assert.deepEqual(apply({ events: [] }, "ACME", first, [], now + 20 * 86_400), []); // two weeks later it is gone
});

test("calls stay small, and hold headlines and names only", () => {
  const calls = inCalls(Array.from({ length: 25 }, (_, i) => ({ symbol: `S${i}`, fresh: Array(i % 3 ? 4 : 40).fill(fresh[0]) })));
  assert.equal(calls.flat().length, 25);
  for (const c of calls) assert.ok(c.length <= A_CALL.companies && c.reduce((t, x) => t + x.fresh.length, 0) <= A_CALL.headlines);
  assert.deepEqual(Object.keys(JSON.parse(asked([{ symbol: "ACME", name: "Acme", known: [{ label: "x", secret: 1 }], fresh, user: "someone" }]))[0]), ["company", "name", "known", "headlines"]);
  assert.deepEqual(SCHEMA.properties.events.items.properties.side.enum, ["good", "bad", "unclear"]);
  // nothing about a member can slip in: what the calling file reads is fixed
  const file = readFileSync(new URL("../src/lib/news-ai/judge.ts", import.meta.url), "utf8");
  assert.deepEqual([...file.matchAll(/from ["']([^"']+)["']/g)].map((m) => m[1]).filter((x) => /[a-z]/.test(x)), ["@anthropic-ai/sdk", "@/lib/supabase/admin", "./rules.mjs"]);
  assert.deepEqual([...file.matchAll(/\.from\("([^"]+)"\)/g)].map((m) => m[1]).filter((t) => t !== "news_judged"), []);
});
