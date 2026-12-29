import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { chaptersOf, STEPS, stepsFor, whereTo } from "../src/lib/guide.mjs";

const NOTHING = { research_ai: false, compare: false, csv_import: false, price_levels: false, admin: false };
const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const all = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? all(join(dir, f.name)) : /\.(tsx|js)$/.test(f.name) ? [readFileSync(join(dir, f.name), "utf8")] : [])).join("\n");

test("every page in the menu and every tab has a step", () => {
  const menu = [...read("components/side-menu.tsx").matchAll(/href: "([^"]+)"/g)].map((m) => m[1]);
  assert.ok(menu.length > 4);
  for (const page of menu) assert.ok(STEPS.some((s) => s.page === page), `${page} has no step`);
  const charts = [...read("components/charts/tabs.js").match(/const TABS = ([^;]+);/)[1].matchAll(/\['(\w+)'/g)].map((m) => m[1]);
  const portfolio = [...read("components/portfolio/plans.tsx").match(/const TABS = \[([^\]]+)\]/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
  for (const id of charts) assert.ok(STEPS.some((s) => s.open === `#sf-tab-${id}`), `the ${id} tab of Charts has no step`);
  for (const id of portfolio) assert.ok(STEPS.some((s) => s.at === `#panel-${id}`), `the ${id} tab of Portfolio has no step`);
});

test("every feature switch has a step", () => {
  const keys = [...read("lib/features.ts").match(/FEATURE_KEYS = \[([^\]]+)\]/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]).filter((k) => k !== "signups" && k !== "news_ai"); // news_ai adds nothing to the page: it only changes who judges the news in the step "moved"
  for (const k of keys) assert.ok(STEPS.some((s) => s.needs === k), `${k} has no step`);
});

test("each step points at something that is in the code", () => {
  const code = all(new URL("../src", import.meta.url).pathname);
  for (const s of STEPS) for (const part of `${s.at ?? ""} ${s.instead ?? ""}`.match(/data-guide=\w+|data-el=\w+|(?<=\.)[a-z][\w-]*|(?<==")[^"]+/g) ?? []) {
    const [key, value] = part.split("=");
    assert.ok(value ? code.includes(`${key}="${value}"`) : code.includes(part), `${s.id} points at ${part}`);
  }
});

test("texts are short and ids are unique", () => {
  assert.equal(new Set(STEPS.map((s) => s.id)).size, STEPS.length);
  for (const s of STEPS) {
    assert.ok(s.title.length <= 32, `${s.id}: long title`);
    assert.ok(s.text.length <= 115, `${s.id}: ${s.text.length} characters`);
    assert.ok((s.act ?? "").length <= 60, `${s.id}: long action`);
  }
});

test("a member sees only what they can use", () => {
  const few = stepsFor(NOTHING), ids = few.map((s) => s.id);
  for (const id of ["askai", "compare", "import", "lines", "admin"]) assert.ok(!ids.includes(id));
  assert.equal(stepsFor({ research_ai: true, compare: true, csv_import: true, price_levels: true, admin: true }).length, STEPS.length);
  const chapters = chaptersOf(few);
  assert.ok(!chapters.some((c) => c.name === "Run the site"));
  assert.equal(chapters[0].from, 0);
  assert.equal(chapters.at(-1).to, few.length - 1);
  chapters.slice(1).forEach((c, i) => assert.equal(c.from, chapters[i].to + 1));
});

test("the guide opens once, and goes on where they stopped", () => {
  const steps = stepsFor(NOTHING), at = steps.findIndex((s) => s.id === "map");
  assert.deepEqual(whereTo(undefined, steps), { open: true, done: false, at: 0 });
  assert.deepEqual(whereTo("at:map", steps), { open: true, done: false, at });
  assert.deepEqual(whereTo("later:map", steps), { open: false, done: false, at });
  assert.equal(whereTo("done", steps).open, false);
  assert.equal(whereTo("later:gone", steps).at, 0);
});
