import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CLAIMS, claimOf } from "../src/lib/visitor/claims.mjs";

const home = readFileSync(new URL("../src/app/page.tsx", import.meta.url), "utf8");
const claim = (id) => CLAIMS.find((c) => c.id === id);

test("every week has a claim, and the list starts again after the last one", () => {
  const sundays = Array.from({ length: CLAIMS.length + 1 }, (_, i) => new Date(Date.UTC(2027, 0, 3 + 7 * i)).toISOString().slice(0, 10));
  assert.deepEqual(sundays.slice(0, -1).map((d) => claimOf(d).id), CLAIMS.map((c) => c.id));
  assert.equal(claimOf(sundays.at(-1)).id, CLAIMS[0].id);
  assert.equal(claimOf("2026-12-27").id, CLAIMS.at(-1).id);
});

test("each claim is short, complete and names no share price", () => {
  for (const c of CLAIMS) {
    assert.ok(c.say.length <= 50 && c.big.length <= 34 && c.than.length <= 130 && c.text.length <= 110 && c.counted, c.id);
    assert.doesNotMatch(Object.values(c).join(" "), /[$€]|undefined|NaN/, c.id);
  }
  assert.equal(new Set(CLAIMS.map((c) => c.id)).size, CLAIMS.length);
});

test("figures that the home page also shows are the same there", () => {
  for (const [id, ...figures] of [["turned", "10.3%", "12.0%"], ["calm", "1 in 3", "1 in 12"], ["earnings", "1 in 4", "1 in 100"]])
    for (const f of figures) assert.ok(claim(id).big.includes(f) && home.includes(f), `${id} ${f}`);
  assert.ok(claim("cheaper").text.includes("1 to 2% more") && home.includes("1 to 2% more"));
});
