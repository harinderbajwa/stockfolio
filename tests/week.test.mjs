import assert from "node:assert/strict";
import { test } from "node:test";
import { remember, topicOf } from "../src/lib/chart-rules/stories.js";
import { firstHours } from "../src/lib/chart-rules/first-hour.js";
import { readHeadline, reasonsOf, rememberReasons } from "../src/lib/chart-rules/reasons.js";
import { knownDate, lineOf, partsOf, readWeek, sharesOf, wentWith } from "../src/lib/chart-rules/week.js";

// Invented prices: weekdays up to Friday, March 12, 2027.
const days = [];
for (let d = Date.UTC(2027, 2, 12); days.length < 300; d -= 86_400_000) if (new Date(d).getUTCDay() % 6) days.unshift(new Date(d).toISOString().slice(0, 10));
const wave = (k, a) => days.map((_, i) => a * Math.sin(i * k) );
const m = wave(1.7, 0.01), g = wave(2.9, 0.012), own = wave(0.7, 0.004);
const prices = (moves) => { let c = 100; return days.map((t, i) => ({ t, c: (c *= 1 + moves[i]) })); };
const market = prices(m), fund = prices(m.map((x, i) => x + g[i]));
const stockOf = (last) => prices(m.map((x, i) => (i >= days.length - last.length ? last[i - days.length + last.length] : 1.5 * x + g[i] + own[i])));
const at = (day, hour = 15) => Date.parse(`${day}T${String(hour + 5).padStart(2, "0")}:00:00Z`) / 1000; // New York winter time
const item = (title, day, hour, publisher = "Reuters") => ({ title, publisher, url: `https://x.test/${encodeURIComponent(title + publisher)}`, at: at(day, hour) });
const [d4, d3, d2, d1, d0] = days.slice(-5);

test("the parts of a move add up to the move as shown", () => {
  for (const last of [-0.042, 0.0315, 0.0004, -0.187]) {
    const p = partsOf(stockOf([last]), market, fund, d1, d0);
    assert.equal(Math.round((p.market + p.group + p.own) * 1000), Math.round(p.move * 1000));
    assert.equal(p.move, Math.round(last * 1000) / 1000);
  }
});

test("a move like the market's and the industry's is given to them", () => {
  const n = days.length - 1, p = partsOf(stockOf([1.5 * m[n] + g[n] - 0.06]), market, fund, d1, d0);
  assert.ok(Math.abs(p.market - 1.5 * m[n]) < 0.004 && Math.abs(p.group - g[n]) < 0.004 && Math.abs(p.own + 0.06) < 0.004);
});

test("no parts without the market's price for that day or with a short past", () => {
  const s = stockOf([-0.04]);
  assert.equal(partsOf(s, market.slice(0, -1), fund, d1, d0), null);
  assert.equal(partsOf(s, null, fund, d1, d0), null);
  assert.equal(partsOf(s.slice(-60), market, fund, d1, d0), null);
  assert.equal(partsOf(s, market, null, d1, d0).group, null);
});

test("the words name the largest part and never a cause", () => {
  assert.equal(wentWith({ move: -0.042, market: -0.005, group: -0.026, own: -0.011 }, "chip stocks", false), "Moved mostly with chip stocks");
  assert.equal(wentWith({ move: -0.042, market: 0.01, group: 0, own: -0.052 }, "chip stocks", false), "Moved mostly on its own");
  assert.equal(wentWith({ move: 0.01, market: 0.005, group: 0.005, own: 0 }, "chip stocks", true), "A normal day. Moved partly with the whole market, partly with chip stocks");
  assert.equal(wentWith({ move: 0, market: 0.005, group: -0.005, own: 0 }, "chip stocks", false), "");
});

test("repeats become one event, and opinions, tips and lists are left out", () => {
  const s = stockOf([-0.06]);
  const got = remember([], [
    item("Regulator opens safety probe into Acme door handle failures", d0, 10),
    item("Acme faces safety probe over door handle failures", d0, 11, "MT Newswires"),
    item("Acme door handle safety probe widens to all models", d0, 12, "Motley Fool"),
    item("3 best stocks to buy instead of Acme", d0, 12), item("Opinion: Acme is finished", d0, 12), item("Acme supports a food drive", d0, 12),
  ], s, "Acme Inc.");
  assert.equal(got.length, 1);
  assert.deepEqual([got[0].topic, got[0].outlets.length], ["recall", 3]);
});

test("an ordinary day keeps what weighs enough", () => {
  const news = [item("Acme unveils a new kettle", d0, 10), item("Acme agrees to buy Bolt for $2 billion", d0, 11)];
  assert.equal(remember([], news, stockOf([-0.06]), "Acme").length, 2);
  assert.deepEqual(remember([], news, stockOf([0.0001]), "Acme").map((e) => e.topic), ["product", "deal"]);
  // but not what weighs little
  assert.deepEqual(remember([], [item("Acme unveils a new kettle", d0, 10, "Zacks"), news[1]], stockOf([0.0001]), "Acme").map((e) => e.topic), ["deal"]);
});

test("the next day's news joins the story, also when the first headlines are gone from the source", () => {
  const s = stockOf([0.001, -0.06, -0.04]);
  const first = remember([], [item("Bolt makes unsolicited takeover offer for Acme", d1, 10)], s.slice(0, -1), "Acme");
  const next = remember(first, [item("Acme rejects unsolicited Bolt takeover offer", d0, 11), item("Judge fines Acme over water pollution", d0, 12)], s, "Acme");
  assert.equal(next.length, 3);
  assert.equal(next[1].story, next[0].story);
  assert.notEqual(next[2].story, next[0].story);
  assert.deepEqual(remember(next, [], s, "Acme"), next); // looking again changes nothing
});

test("the page shows the story and the move since the close before it", () => {
  const live = stockOf([0.001, -0.06, -0.04]);
  const events = remember([], [item("Bolt makes unsolicited takeover offer for Acme", d1, 10), item("Acme rejects unsolicited Bolt takeover offer", d0, 11)], live, "Acme");
  const week = readWeek({ live, daily: live.slice(0, -1), marketLive: market, fundLive: fund, info: { group: { name: "chip stocks" }, events, filings: [], report: null, seen: at(d4), econ: [] } });
  const today = week.days.at(-1);
  assert.equal(week.days.length, 5);
  assert.ok(today.live && today.more.text.includes("Down 9.8% since"), today.more.text);
  assert.equal(today.more.news.length, 1);
  assert.match(lineOf(week), /its own \(Takeover or sale\)|\. In the news: Takeover or sale$/);
});

test("days after an earnings report are counted from it", () => {
  const live = stockOf([0.001, -0.1, -0.01, -0.01]), info = { group: null, events: [], filings: [], report: { day: d3, when: "after" }, seen: null, econ: [{ day: d0, names: ["Jobs report"] }] };
  const week = readWeek({ live, daily: live, marketLive: market, fundLive: null, info });
  assert.equal(week.days[2].more, null); // the day it reacted
  assert.match(week.days[4].more.text, /^Day 3 after its earnings report of .*Down 11\.8% since/);
  assert.ok(d2 < d1);
});

test("heavy news is still shown the days after, when nothing new came out", () => {
  const live = stockOf([0.001, -0.06, -0.02, -0.01]), events = remember([], [item("Bolt agrees to buy Acme for $2 billion", d2, 10)], live, "Acme");
  const week = readWeek({ live, daily: live, marketLive: market, fundLive: null, info: { group: null, events, filings: [], report: null, seen: at(d4), econ: [] } });
  assert.match(week.days[3].more.text, /^The day after this news\. Down 7\.9% since/);
  assert.match(week.days[4].more.text, /^2 trading days after this news\. Down 8\.8% since/);
  assert.equal(week.days[1].more, null);
});

test("a headline's subject", () => {
  for (const [title, topic] of [["FDA begins review of Acme vaccine", "drug"], ["Acme cuts full-year forecast", "results"], ["Acme names Jo Doe as chief financial officer", "people"], ["Broker cuts Acme price target", "rating"], ["Acme upgrades its kettles", undefined]]) assert.equal(topicOf(title)?.id, topic, title);
});

test("shares of a move add up to 100, and there are none when the parts pull both ways", () => {
  assert.deepEqual(sharesOf([-0.014, -0.011, -0.029], -0.054), [26, 20, 54]);
  for (const parts of [[0.01, 0.01, 0.01], [0.001, 0.002, 0.004], [0.05]]) assert.equal(sharesOf(parts, parts.reduce((t, x) => t + x, 0)).reduce((t, x) => t + x, 0), 100);
  assert.equal(sharesOf([0.01, -0.03], -0.02), null);
  assert.equal(sharesOf([0, 0], 0), null);
});

test("a headline about markets is read for its way and its reason", () => {
  assert.deepEqual(readHeadline("Wall Street falls as Cuba tensions rattle investors", "SPY"), { way: -1, reasons: ["Cuba"] });
  assert.deepEqual(readHeadline("Chipmakers slide after new export controls", "SMH"), { way: -1, reasons: ["chip export rules"] });
  assert.equal(readHeadline("Why are stocks down today?", "SPY"), null);
  assert.equal(readHeadline("Chipmakers slide after new export controls", "JETS"), null);
  assert.equal(readHeadline("FTSE 100 today: Stocks pare gains as oil rally fades", "SPY"), null);
  assert.equal(readHeadline("Tech stocks could rebound amid strong earnings, broker says", "XLK"), null);
  assert.equal(readHeadline("Acme shares fall on weak forecast", "SMH"), null);
});

test("market news stands beside the market's part, only when that part counts and went that way", () => {
  const drop = (moves, last) => prices(moves.map((x, i) => (i === days.length - 1 ? last : x)));
  const mk = drop(m, -0.02), fd = drop(m.map((x, i) => x + g[i]), -0.04), live = stockOf([-0.08]);
  const list = [item("Stocks fall as Cuba tensions rise", d1, 11), item("Wall Street falls on Cuba tensions", d0, 11), item("Stocks rise as Fed signals rate cuts", d0, 12), item("Chipmakers slide after new export controls", d0, 12), item("Stocks fall as Iran attack looms", d0, 12, "Some Blog")];
  const around = { market: rememberReasons([], list, days, "SPY"), group: rememberReasons([], list, days, "SMH") };
  assert.ok(!around.market.some((n) => n.publisher === "Some Blog"));
  assert.deepEqual(rememberReasons(around.market, list, days, "SPY"), around.market); // looking again adds nothing
  const info = { group: { name: "chip stocks", fund: "SMH" }, around, events: [], filings: [], report: null, seen: at(days.at(-9)), econ: [] };
  const week = readWeek({ live, daily: live, marketLive: mk, fundLive: fd, info }), today = week.days.at(-1), [whole, group, own] = today.rows;
  assert.deepEqual(whole.reasons.map((r) => [r.words, r.since, r.today]), [["Cuba", d1, true]]);
  assert.deepEqual(group.reasons.map((r) => r.words), ["chip export rules"]);
  assert.equal(whole.share + group.share + own.share, 100);
  assert.match(lineOf(week), /% the whole market \(Cuba\)/);
  assert.equal(today.unknown, own.share >= 20);
  // the market rose instead: nothing about a fall
  assert.ok(!reasonsOf(around.market, days, days.length - 1, 0.01, "SPY").some((r) => r.words === "Cuba"));
  // without that day's headlines we can't say that there was no reason
  assert.equal(readWeek({ live, daily: live, marketLive: mk, fundLive: fd, info: { ...info, seen: null } }).days.at(-1).unknown, false);
});

test("known dates: the dividend, and the third Friday", () => {
  const before = { t: "2027-03-18", c: 50 };
  assert.match(knownDate("2027-03-19", [{ day: "2027-03-19", amount: 0.5 }], before), /^Dividend day: .*\$0\.50 a share\. .*1\.0%\.$/);
  assert.match(knownDate("2027-03-19", [], before), /quarter/);
  assert.match(knownDate("2027-02-19", undefined, before), /month/);
  assert.equal(knownDate("2027-03-12", undefined, before), null);
});

test("the hour after a filing, only when it stands alone and there are prices", () => {
  // 100 until 16:00, then 90; the fund 50 and then 49.5. New York winter time
  const day = at(d0, 0), bars = (before, after) => Array.from({ length: 192 }, (_, i) => ({ t: day + 4 * 3600 + i * 300, c: i < 144 ? before : after })), own = bars(100, 90), beside = bars(50, 49.5);
  const results = { url: "a", at: at(d0, 16) + 600, results: true, routine: false }, boss = { url: "b", at: at(d0, 16) + 900, results: false, routine: false }, vote = { ...boss, url: "c", routine: true };
  const h = firstHours([results, boss, vote], [{ at: at(d0, 16) + 1200 }], own, beside, null);
  assert.deepEqual(Object.keys(h), ["a"]); // the change of managers came in the same hour, the vote says little
  assert.ok(Math.abs(h.a.move + 0.1) < 1e-9 && Math.abs(h.a.beside + 0.01) < 1e-9);
  const noon = { url: "d", at: at(d0, 12), results: false, routine: false };
  assert.ok(firstHours([noon], [], own, beside, null).d);
  assert.deepEqual(firstHours([noon], [{ at: noon.at + 600 }], own, beside, null), {}); // other news in that hour
  assert.deepEqual(firstHours([{ ...noon, at: at(d0, 19) + 3000 }], [], own, beside, null), {}); // no prices an hour later
  assert.deepEqual(firstHours([noon], [], own.filter((b) => b.t < noon.at), beside, null), {}); // the hour is not over
  // the fund hardly traded: the market stands beside it
  assert.deepEqual([firstHours([noon], [], own, beside.slice(0, 5), beside).d.industry, firstHours([noon], [], own, null, null)], [false, {}]);
  const week = readWeek({ live: stockOf([-0.08]), daily: stockOf([-0.08]), marketLive: market, fundLive: fund, info: { group: { name: "chip stocks", fund: "SMH" }, events: [], filings: [{ ...noon, words: "a new major agreement" }], hours: { d: { move: -0.064, beside: -0.003, industry: true } }, report: null, seen: null, econ: [] } });
  assert.equal(week.days.at(-1).news[0].hour, "An hour later: down 6.4%. Chip stocks: down 0.3%.");
});

test("news the AI judged stands on the day it was felt, and the days before it saw go by the words", () => {
  const live = stockOf([0.001, -0.06, -0.02, -0.03]), n = (title, day, hour, publisher = "Reuters") => item(title, day, hour, publisher);
  const judged = { since: at(d3), events: [{ label: "Rival off blacklist", kind: "rival", side: "bad", outlets: [], news: [n("Bolt off blacklist? Acme under pressure", d1, 17, "Stocktwits"), n("Bolt removed from blacklist", d1, 18), n("Bolt cheers", d2, 11)] }] };
  const events = remember([], [n("Acme wins $1 billion contract", d3, 11)], live, "Acme");
  const week = readWeek({ live, daily: live, marketLive: market, fundLive: null, info: { group: null, events, judged, filings: [{ words: "its earnings results", url: "s", at: at(d0, 16) + 60, results: true, routine: false }], report: { day: d0, when: "after", actual: 2, expected: 1 }, seen: at(d4), econ: [] } });
  const own = (d) => week.days.find((x) => x.day === d).items.own;
  assert.deepEqual(own(d0).map((x) => [x.label, x.side, x.size, x.outlets, x.news[0].publisher]), [["Rival off blacklist", "bad", 2, 2, "Reuters"]]); // the outlet that reports comes first
  assert.equal(own(d2).length, 1);
  assert.deepEqual(own(d3).map((x) => [x.kind, x.side]), [["order", "good"]]);
  assert.deepEqual(week.since.map((x) => [x.kind, x.side, x.size]), [["results", "good", 3]]); // more than expected, after the last close
  assert.match(lineOf(week), /Rival off blacklist/);
});

test("two reasons never stand beside the same headline", () => {
  const mk = prices(m.map((x, i) => (i === days.length - 1 ? -0.02 : x))), live = stockOf([-0.03]), both = item("Stocks fall on Cuba tensions, AI jitters", d0, 11);
  const read = (list) => readWeek({ live, daily: live, marketLive: mk, fundLive: null, info: { group: null, around: { market: rememberReasons([], list, days, "SPY") }, events: [], filings: [], report: null, seen: at(days.at(-9)), econ: [] } }).days.at(-1);
  const one = read([both]), two = read([{ ...both, at: both.at + 7200 }, item("Wall Street slips on AI jitters", d0, 12, "Associated Press")]);
  assert.deepEqual([one.rows[0].reasons.length, one.items.market.length], [2, 1]);
  assert.equal(new Set(two.items.market.map((x) => x.news[0].url)).size, 2);
});
