import assert from "node:assert/strict";
import test from "node:test";
import { once, readForm4, readInsiders } from "../src/lib/chart-rules/insiders.js";

const trade = (code, side, shares, price) => `<nonDerivativeTransaction><transactionDate><value>2026-11-02</value></transactionDate><transactionCoding><transactionCode>${code}</transactionCode></transactionCoding>
  <transactionAmounts><transactionShares><value>${shares}</value></transactionShares><transactionPricePerShare><value>${price}</value><footnoteId id="F1"/></transactionPricePerShare>
  <transactionAcquiredDisposedCode><value>${side}</value></transactionAcquiredDisposedCode></transactionAmounts></nonDerivativeTransaction>`;
const report = (id, job, ...trades) => `<ownershipDocument><reportingOwner><reportingOwnerId><rptOwnerCik>${id}</rptOwnerCik></reportingOwnerId><reportingOwnerRelationship>${job}</reportingOwnerRelationship></reportingOwner>${trades.join("")}</ownershipDocument>`;
const boss = (title) => `<isDirector>1</isDirector><isOfficer>true</isOfficer><officerTitle>${title}</officerTitle>`;

test("only purchases on the open market by those who run the company count", () => {
  assert.deepEqual(readForm4(report("7", boss("President and CEO"), trade("P", "A", 1000, 12.5), trade("A", "A", 5000, 0), trade("S", "D", 300, 13))), [{ id: "7", role: "the CEO", day: "2026-11-02", shares: 1000, price: 12.5 }]);
  assert.deepEqual(readForm4(report("8", "<isTenPercentOwner>1</isTenPercentOwner>", trade("P", "A", 1000, 12.5))), []);
  assert.equal(readForm4(report("9", "<isDirector>1</isDirector>", trade("P", "A", 1, 1)))[0].role, "a director");
  assert.equal(readForm4(report("9", boss("EVP, Chief Financial Officer"), trade("P", "A", 1, 1)))[0].role, "the finance chief");
  assert.equal(readForm4(report("9", boss("CEO, Asia Division"), trade("P", "A", 1, 1)))[0].role, "a manager");
});

test("a corrected report does not count twice", () => {
  const p = readForm4(report("7", boss("CEO"), trade("P", "A", 1000, 12.5)));
  assert.equal(once([...p, ...p]).length, 1);
});

test("the fact always comes with how little it has meant", () => {
  const p = (id, role, shares) => ({ id, role, day: "2026-11-02", shares, price: 100 }), since = "2026-09-28";
  const one = readInsiders({ since, purchases: [p("1", "the CEO", 25000), p("1", "the CEO", 1000)] }), three = readInsiders({ since, purchases: [p("1", "the CEO", 100), p("2", "a director", 200), p("3", "a director", 7)] });
  assert.equal(one.big, "The CEO bought $2.6 million");
  assert.equal(three.big, "Three of them bought $31,000");
  for (const r of [one, three]) assert.match(r.text, /since September 28\. It has meant little: 40 in 100 .* 37 in 100/);
  assert.equal(readInsiders({ since, purchases: [p("1", "a director", 12)] }).big, "A director bought $1,200");
  assert.equal(readInsiders({ since, purchases: [] }).big, "None bought");
});
