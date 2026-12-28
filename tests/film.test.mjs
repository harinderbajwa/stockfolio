import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DIVIDEND_TEST } from "../src/lib/chart-rules/dividend.js";
import { RISK_TEST } from "../src/lib/chart-rules/risk.js";
import { STEPS } from "../src/lib/guide.mjs";

// The film on the home page has to keep up with the app. How to change it: README, "The film on the home page".
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const { scenes, leftOut } = JSON.parse(read("scripts/home-film/scenes.json"));
const seconds = scenes.reduce((t, s) => t + s.seconds, 0);

test("every step of the guide is in the film, or left out for a reason", () => {
  const shown = scenes.flatMap((s) => s.shows), left = Object.values(leftOut).flat(), ids = STEPS.map((s) => s.id);
  for (const id of ids) assert.ok(shown.includes(id) || left.includes(id), `Is "${id}" worth a place in the home page film? Add it to a scene or to leftOut in scripts/home-film/scenes.json`);
  for (const id of [...shown, ...left]) assert.ok(ids.includes(id), `the film speaks of "${id}", which is no longer in the app`);
  for (const id of shown) assert.ok(!left.includes(id), `${id} is both shown and left out`);
});

test("the film was made again after its words changed", () => {
  const captions = read("public/film/home.vtt").split("\n\n").slice(1).map((c) => c.trim().split("\n")[1]);
  assert.deepEqual(captions, scenes.flatMap((s) => s.say));
});

test("the film is short", () => {
  assert.ok(seconds <= 90, `${seconds} seconds`);
});

test("figures in the film are the ones we measured", () => {
  const film = read("scripts/home-film/film.html");
  assert.ok(film.includes(`Math.round(${RISK_TEST.inside} * c)} in 100`));
  assert.equal(film.match(/const missed = new Set\(\[([^\]]+)\]/)[1].split(",").length, 100 - RISK_TEST.inside);
  DIVIDEND_TEST.odds.forEach((o, i) => assert.ok(film.includes(`"${o}", ${DIVIDEND_TEST.cut[i]}]`), o));
  assert.ok(film.includes(`${DIVIDEND_TEST.cases.toLocaleString("en-US")} past cases of US companies, ${DIVIDEND_TEST.from} to ${DIVIDEND_TEST.to}`));
  assert.ok(film.includes(`${RISK_TEST.stocks} US stocks, ${RISK_TEST.from} to ${RISK_TEST.to}`));
});
