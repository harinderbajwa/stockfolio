import assert from "node:assert/strict";
import test from "node:test";
import { atNight, nightPrice } from "../src/lib/night.mjs";

const at = (iso) => Date.parse(iso) / 1000;

test("nights from Sunday to Thursday, 9 PM to 4 AM in New York", () => {
  const pre = at("2026-12-28T04:00:00-05:00"); // Monday
  assert.equal(atNight(at("2026-12-27T20:59:00-05:00"), pre), false);
  assert.equal(atNight(at("2026-12-27T21:00:00-05:00"), pre), true);
  assert.equal(atNight(at("2026-12-28T02:24:00-05:00"), pre), true);
  assert.equal(atNight(at("2026-12-28T04:00:00-05:00"), pre), false);
  assert.equal(atNight(at("2026-12-28T21:30:00-05:00"), pre), true); // Yahoo still on the day that ended
  assert.equal(atNight(at("2026-07-14T21:30:00-04:00"), undefined), true); // summer time
  assert.equal(atNight(at("2026-07-14T20:30:00-04:00"), undefined), false);
});

test("closed on weekends and holidays", () => {
  assert.equal(atNight(at("2026-12-18T22:00:00-05:00"), at("2026-12-18T04:00:00-05:00")), false); // Friday
  assert.equal(atNight(at("2026-12-19T22:00:00-05:00"), at("2026-12-21T04:00:00-05:00")), false); // Saturday
  assert.equal(atNight(at("2026-12-25T01:00:00-05:00"), at("2026-12-28T04:00:00-05:00")), false); // Christmas, a Friday
  assert.equal(atNight(at("2026-12-24T22:00:00-05:00"), at("2026-12-28T04:00:00-05:00")), false); // the evening before it
});

test("only a price that was made at night", () => {
  const now = at("2026-12-28T02:24:00-05:00"), pre = at("2026-12-28T04:00:00-05:00"), day = at("2026-12-28T11:00:00-05:00");
  assert.equal(nightPrice(97.5, 101.2, 100.4, now, pre), 97.5);
  assert.equal(nightPrice(97.5, 101.2, null, now, pre), 97.5);
  assert.equal(nightPrice(97.5, 101.2, 100.4, day, pre), null);
  assert.equal(nightPrice(50, 50, 50.0006, now, pre), null); // nothing traded tonight
  assert.equal(nightPrice(undefined, 101.2, 100.4, now, pre), null);
  assert.equal(nightPrice(50, 101.2, 100.4, now, pre), null); // two for one split
});
