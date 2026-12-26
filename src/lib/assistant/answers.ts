import "server-only";
import { nameOfGroup, inGroup } from "@/lib/chart-rules/group";
import { getFundFile } from "@/lib/fund-file";
import { loadHoldings } from "@/lib/holdings";
import { asks, later, lookBack, nyDay } from "@/lib/look-back";
import { readResults } from "@/lib/my-results";
import { keep } from "@/lib/newest-figures";
import { clean, SURE } from "@/lib/plans";
import { sumUp, type Line } from "@/lib/portfolio";
import { getPast } from "@/lib/prices";
import { Prices } from "@/lib/results";
import { fetchIndustry, fetchQuotes, fetchReportsOf, TICKER_RE, TtlCache } from "@/lib/yahoo";
import type { Answer } from "./answer";
import { readLog, readPlans, readTrades, readWatch, type Member } from "./member";
import { GROUP_KEYS, sort, type Sorted } from "./sort.mjs";

// The portfolio assistant: a bookkeeper and calculator for the member's own records. There is no AI in it. A question is
// sorted by fixed rules (sort.mjs), one function works out the figures, and the sentences are written here. It reads and
// never writes: an alert is only proposed, and set by the member. It says nothing about what a stock is worth, what
// to do with it, or what suits somebody, and general research stays on Charts.

const AT_ONCE = 8, MOST = 60, BATCH = 20, DAY = 86_400_000;
const usd = (v: number, digits = 0) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
const pct = (v: number) => `${(Math.abs(v) * 100).toFixed(Math.abs(v) < 0.0995 ? 1 : 0)}%`;
const part = (v: number) => (v > 0 && v < 0.0005 ? "under 0.1%" : pct(v));
const moved = (v: number) => (Math.abs(v) < 0.0005 ? "unchanged" : `${v < 0 ? "down" : "up"} ${pct(v)}`);
const tone = (v: number) => (Math.abs(v) < 0.0005 ? undefined : v < 0 ? ("neg" as const) : ("pos" as const));
const shares = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 4 })} ${n === 1 ? "share" : "shares"}`;
const date = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const listed = (a: string[]) => (a.length > 8 ? `${a.slice(0, 8).join(", ")} and ${a.length - 8} more` : a.join(", "));
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const today = () => nyDay(new Date());
const chart = (s: string) => `/charts#${encodeURIComponent(s)}`;

async function each<A, B>(list: A[], run: (a: A) => Promise<B>): Promise<(B | null)[]> {
  const out: (B | null)[] = list.map(() => null);
  let next = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (next < list.length) { const i = next++; out[i] = await run(list[i]).catch(() => null); } }));
  return out;
}

const EMPTY = (title: string): Answer => ({ title, says: "Add how many shares you own first. Then we can work this out.", links: [{ text: "Add your stocks", href: "/account#robinhood" }] });

/** What they own with what it is worth now, the most first. `worth` of a line is never null here. */
async function owned(m: Member) {
  const { holdings, failed } = await loadHoldings(m.db, m.userId);
  if (failed) throw new Error("could not read their stocks");
  const ask = holdings.map((h) => h.s).filter((s) => TICKER_RE.test(s)), parts = Array.from({ length: Math.ceil(ask.length / BATCH) }, (_, i) => ask.slice(i * BATCH, i * BATCH + BATCH));
  const quotes = Object.fromEntries((await Promise.all(parts.map(fetchQuotes))).flat().map((q) => [q.s, q])), { lines, totals } = sumUp(holdings, quotes);
  const known = lines.filter((l): l is Line & { worth: number; part: number } => l.worth != null).sort((a, b) => b.worth - a.worth), left = lines.filter((l) => l.worth == null).map((l) => l.s);
  return { lines: known, totals, quotes, notes: left.length ? [`Left out, because the number of shares or the price is missing: ${listed(left)}.`] : [] };
}

async function largest(m: Member): Promise<Answer> {
  const { lines, notes } = await owned(m), title = "Your largest holdings", shown = lines.slice(0, 10);
  if (!lines.length) return EMPTY(title);
  return {
    title, big: { text: pct(shown.reduce((t, l) => t + l.part, 0)), label: lines.length > 10 ? "of your money in stocks is in these ten" : `of your money in stocks is in these ${lines.length}` }, notes,
    lines: shown.map((l) => ({ stock: l.s, label: l.s, text: usd(l.worth), sub: part(l.part) })),
  };
}

async function worth(m: Member): Promise<Answer> {
  const { lines, totals: t, notes } = await owned(m), title = "What your stocks are worth";
  if (!lines.length) return EMPTY(title);
  return {
    title, big: { text: usd(t.worth), label: "all your stocks today" },
    lines: [...(t.gain != null ? [{ label: "Since you bought", text: `${usd(Math.abs(t.gain))} ${t.gain < 0 ? "less" : "more"}`, sub: moved(t.gainPct!), tone: tone(t.gainPct!) }] : []), ...(t.day != null ? [{ label: "Latest trading day", text: `${usd(Math.abs(t.day))} ${t.day < 0 ? "less" : "more"}`, sub: moved(t.dayPct!), tone: tone(t.dayPct!) }] : [])],
    notes: [...notes, "Stocks and funds only, without cash, options or dividends.", ...(t.unpaid ? [`${t.unpaid} ${t.unpaid === 1 ? "stock is" : "stocks are"} not in the gain, because the price paid is missing.`] : [])],
  };
}

type FundFile = Awaited<ReturnType<typeof getFundFile>>;
const fundOf = (file: FundFile, s: string) => (Object.hasOwn(file.funds, s) ? file.funds[s] : null);
const main = (file: FundFile, s: string) => (Object.hasOwn(file.also, s) ? file.also[s] : s);
/** Funds of theirs that we can't look into. */
const shut = (file: FundFile, lines: { s: string }[], quotes: Record<string, { fund: boolean }>) => {
  const of = lines.filter((l) => quotes[l.s]?.fund && !fundOf(file, l.s)).map((l) => l.s);
  return of.length ? [`We have no list of what is inside ${listed(of)}, so ${of.length === 1 ? "it does" : "they do"} not count here.`] : [];
};
const LATE = "What is inside a fund comes from its last report to the SEC, so it can have changed since.";

async function company(m: Member, s: string): Promise<Answer> {
  const [file, { lines, totals, quotes, notes }] = await Promise.all([getFundFile(), owned(m)]), title = `What you own of ${s}`, own = main(file, s);
  if (!lines.length) return EMPTY(title);
  const direct = lines.filter((l) => main(file, l.s) === own), money = direct.reduce((t, l) => t + l.worth, 0);
  const inside = fundOf(file, s) ? [] : lines.flatMap((l) => { const p = fundOf(file, l.s)?.in[own]; return p ? [{ s: l.s, p, money: (l.worth * p) / 100 }] : []; }).sort((a, b) => b.money - a.money), through = inside.reduce((t, x) => t + x.money, 0);
  if (!money && !through) return { title, big: { text: "None", label: "in your stocks and in the funds we can look into" }, notes: [...notes, ...shut(file, lines, quotes)], links: [{ text: `Research on ${s}`, href: chart(s) }] };
  return {
    title, big: { text: part((money + through) / totals.worth), label: `of your money in stocks is in ${s}, ${usd(money + through)}` },
    lines: [
      ...direct.map((l) => ({ stock: l.s, label: `${shares(l.shares!)} of ${l.s}`, text: usd(l.worth), sub: l.gainPct == null ? part(l.part) : `${part(l.part)}, ${moved(l.gainPct)} since you bought` })),
      ...inside.slice(0, 10).map((x) => ({ stock: x.s, label: `Inside ${x.s}`, text: usd(x.money), sub: `${part(x.p / 100)} of the fund` })),
    ],
    notes: [...notes, ...(inside.length ? [LATE] : []), ...shut(file, lines, quotes)], links: [{ text: "Your notes on it", href: "#plans" }],
  };
}

const industries = new TtlCache<Awaited<ReturnType<typeof fetchIndustry>>>(24 * 60 * 60_000);
/** What of their money is in the companies of an industry, also inside funds. */
async function inIndustry(m: Member, group: string) {
  if (!GROUP_KEYS.includes(group)) throw new Error("unknown industry");
  const [file, mine] = await Promise.all([getFundFile(), owned(m)]), set = fundOf(file, group), name = nameOfGroup(group)!;
  if (!set) throw new Error(`no report of ${group}`);
  const single = mine.lines.filter((l) => !fundOf(file, l.s) && !mine.quotes[l.s]?.fund), about = await each(single, (l) => keep(industries, l.s, () => fetchIndustry(l.s)));
  const ours = new Set([...Object.keys(set.in), ...single.filter((_, i) => about[i] && inGroup(group, about[i].sector, about[i].industry)).map((l) => main(file, l.s))]);
  const found = mine.lines.map((l) => {
    const f = fundOf(file, l.s), share = f ? Math.min(1, Object.entries(f.in).reduce((t, [c, p]) => t + (ours.has(c) ? p : 0), 0) / 100) : ours.has(main(file, l.s)) ? 1 : 0;
    return { s: l.s, share, money: l.worth * share };
  }).filter((x) => x.money > 0).sort((a, b) => b.money - a.money);
  const lost = single.filter((l, i) => !about[i] && !ours.has(main(file, l.s))).map((l) => l.s);
  return {
    name, mine, money: found.reduce((t, x) => t + x.money, 0), found,
    lines: found.slice(0, 10).map((x) => ({ stock: x.s, label: x.share === 1 ? x.s : `Inside ${x.s}`, text: usd(x.money), sub: x.share === 1 ? "all of it" : `${part(x.share)} of the fund` })),
    notes: [...mine.notes, `“${cap(name)}” means the companies in the fund ${group}, and stocks of yours that Yahoo Finance lists in that industry. Smaller ones inside your funds may be missed.`, LATE, ...shut(file, mine.lines, mine.quotes),
      ...(lost.length ? [`We could not look up the industry of ${listed(lost)}.`] : []), ...(found.length > 10 ? [`Only the largest 10 of ${found.length} are listed.`] : [])],
  };
}

async function group(m: Member, fund: string): Promise<Answer> {
  const g = await inIndustry(m, fund), title = `Your money in ${g.name}`;
  if (!g.mine.lines.length) return EMPTY(title);
  return { title, big: { text: part(g.money / g.mine.totals.worth), label: `of your money in stocks, ${usd(g.money)}` }, lines: g.lines, notes: g.notes };
}

async function whatIf(m: Member, x: { group?: string; stock: string | null; percent: number }): Promise<Answer> {
  const by = Math.max(-100, Math.min(500, x.percent)) / 100, verb = by < 0 ? "fell" : "rose", only = "This is only arithmetic on your own question. Nothing else moves in it, and in real life other stocks usually move too.";
  let name: string, money: number, all: number, lines: Answer["lines"], notes: string[];
  if (x.group) { const g = await inIndustry(m, x.group); ({ name, money, lines, notes } = g); all = g.mine.totals.worth; }
  else {
    const s = x.stock!, [file, mine] = await Promise.all([getFundFile(), owned(m)]), own = main(file, s);
    const found = mine.lines.map((l) => ({ s: l.s, money: main(file, l.s) === own ? l.worth : (l.worth * (fundOf(file, l.s)?.in[own] ?? 0)) / 100 })).filter((f) => f.money > 0).sort((a, b) => b.money - a.money);
    name = s; money = found.reduce((t, f) => t + f.money, 0); all = mine.totals.worth; notes = [...mine.notes, LATE, ...shut(file, mine.lines, mine.quotes)];
    lines = found.slice(0, 10).map((f) => ({ stock: f.s, label: main(file, f.s) === own ? f.s : `Inside ${f.s}`, text: usd(f.money) }));
  }
  const title = `If ${name} ${verb} ${pct(by)}`;
  if (!all) return EMPTY(title);
  return { title, big: { text: `${usd(Math.abs(money * by))} ${by < 0 ? "less" : "more"}`, label: `all your stocks together ${moved((money * by) / all)}`, tone: money ? tone(by) : undefined }, lines, says: only, notes };
}

async function trades(m: Member, x: { stock: string | null; days?: number }): Promise<Answer> {
  const days = x.days ?? 183, from = later(today(), -days), title = `Your trades${x.stock ? ` in ${x.stock}` : ""} since ${date(from)}`, all = await readTrades(m);
  if (!all.length) return { title, says: "Your trades come from the report you upload. There is none yet.", links: [{ text: "Upload a report", href: "/account#robinhood" }] };
  const list = all.filter((t) => t.date >= from && (!x.stock || t.symbol === x.stock)), deals = list.filter((t) => t.kind === "buy" || t.kind === "sell"), sum = (kind: string) => deals.filter((t) => t.kind === kind).reduce((s, t) => s + Math.abs(t.shares) * (t.price ?? 0), 0), n = (kind: string) => deals.filter((t) => t.kind === kind).length, other = list.length - deals.length;
  return {
    title, big: { text: String(deals.length), label: deals.length === 1 ? "purchase or sale" : "purchases and sales" },
    says: deals.length ? `${n("buy")} bought for ${usd(sum("buy"))}, ${n("sell")} sold for ${usd(sum("sell"))}.` : undefined,
    lines: deals.slice(0, 20).map((t) => ({ stock: t.symbol, label: `${t.kind === "buy" ? "Bought" : "Sold"} ${shares(Math.abs(t.shares))} of ${t.symbol}`, text: t.price == null ? "no price" : usd(Math.abs(t.shares) * t.price, 2), sub: `${date(t.date)}${t.auto ? ", automatic" : ""}` })),
    notes: [`From the report you uploaded. Its last trade is of ${date(all[0].date)}.`, ...(deals.length > 20 ? [`Only the newest 20 of ${deals.length} are listed.`] : []), ...(other ? [`${other} other entries, such as transfers and splits, are not counted.`] : [])],
    links: [{ text: "Download all your data", href: "/account/data" }],
  };
}

async function compare(m: Member): Promise<Answer> {
  const title = "You against the S&P 500", { results: r, trades: has, check, unread } = await readResults(m.userId, m.db);
  if (!has || !r || !r.put) return { title, says: "This needs your trades. They come from the report you upload.", links: [{ text: "Upload a report", href: "/account#robinhood" }] };
  return {
    title, big: { text: `${usd(Math.abs(r.you - r.index))} ${r.you < r.index ? "less" : "more"}`, label: "than the same money in the S&P 500", tone: tone(r.you - r.index) },
    lines: [{ label: "Your stocks made", text: `${r.you < 0 ? "−" : ""}${usd(Math.abs(r.you))}`, tone: tone(r.you) }, { label: "The S&P 500 would have made", text: `${r.index < 0 ? "−" : ""}${usd(Math.abs(r.index))}`, tone: tone(r.index) }],
    notes: [`Every purchase from ${date(r.from)} to ${date(r.to)} is set against the same money put in an S&P 500 fund that day. Dividends count on both sides.`, ...(check.length ? [`The trades of ${listed(check)} have gaps, often because the report starts too late.`] : []), ...(unread.length ? [`Prices of ${listed(unread)} could not be loaded.`] : []), ...(r.unpriced.length ? [`No price for ${listed(r.unpriced)}.`] : [])],
    links: [{ text: "See it over time", href: "#did" }],
  };
}

/** Each holding's part of the gap to the S&P 500: its weight times how far it went apart. Together they are the whole gap. */
async function difference(m: Member, days: number): Promise<Answer> {
  const title = `Your stocks and the S&P 500 over ${days === 1 ? "a day" : `${days} days`}`, { holdings, failed } = await loadHoldings(m.db, m.userId), spyPast = await getPast("SPY");
  if (failed || !spyPast) throw new Error("could not read their stocks or the S&P 500");
  const spy = new Prices(spyPast), to = spy.last, from = days === 1 ? spyPast.days.at(-2)! : later(to, -days), list = holdings.filter((h) => TICKER_RE.test(h.s) && h.shares).slice(0, MOST), pasts = await each(list, (h) => getPast(h.s));
  const back = (p: Prices) => { const a = p.close(from), b = p.close(to); return a && b ? { a, move: (b + p.dividends(from, to)) / a - 1 } : null; };
  const rows = list.flatMap((h, i) => { const p = pasts[i], r = p?.days.length ? back(new Prices(p)) : null; return r ? [{ s: h.s, put: r.a * h.shares!, move: r.move }] : []; }), index = back(spy)?.move, total = rows.reduce((t, r) => t + r.put, 0);
  if (!total || index == null) return EMPTY(title);
  const you = rows.reduce((t, r) => t + r.put * r.move, 0) / total, gap = you - index, left = holdings.filter((h) => !rows.some((r) => r.s === h.s)).map((h) => h.s), points = (v: number) => `${v < 0 ? "−" : "+"}${(Math.abs(v) * 100).toFixed(1)} points`;
  const by = rows.map((r) => ({ ...r, part: r.put / total, gap: (r.put / total) * (r.move - index) })).sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
  return {
    title, big: { text: Math.abs(gap) < 0.0005 ? "The same" : `${(Math.abs(gap) * 100).toFixed(1)} points ${gap < 0 ? "behind" : "ahead"}`, label: `your stocks ${moved(you)}, the S&P 500 ${moved(index)}`, tone: tone(gap) }, says: "These made most of the difference:",
    lines: by.slice(0, 6).map((r) => ({ stock: r.s, label: `${r.s}, ${moved(r.move)}`, text: points(r.gap), sub: `${part(r.part)} of your money at the start`, tone: tone(r.gap) })),
    notes: [`From ${date(from)} to ${date(to)}, with dividends. It takes the shares you have today as if you had them all that time, so trades in between are not counted.`, "Points are how much a stock moved the difference: its part of your money times how far it went apart from the S&P 500. All of them together are the whole difference.", ...(left.length ? [`Left out, because the number of shares or the price is missing: ${listed(left)}.`] : [])],
  };
}

async function notes(m: Member, s: string): Promise<Answer> {
  const [log, plans, all] = await Promise.all([readLog(m, s), readPlans(m), readTrades(m)]), plan = plans.find((p) => p.symbol === s), title = `What you wrote about ${s}`;
  const bought = log.findLast((r) => r.kind === "decision" && (r.text === "Buy it" || r.text === "Buy more")), first = log.find((r) => r.kind === "reason"), trade = all.findLast((t) => t.symbol === s && t.kind === "buy"), then = bought?.why || (bought && log.findLast((r) => r.kind === "reason" && r.at <= bought.at)?.text) || first?.text, now = plan?.why.trim();
  const when = bought?.why || (bought && then !== first?.text) ? bought!.at : first?.at, at = bought ?? first, quote: NonNullable<Answer["quote"]> = [];
  if (then) quote.push({ text: then.trim(), label: `${date(nyDay(when!))}${at?.price ? `, at ${usd(Number(at.price), 2)}` : ""}${bought?.sure ? `, ${SURE[bought.sure].toLowerCase()}` : ""}` });
  if (now && now !== then?.trim()) quote.push({ text: now, label: `Your reason today, written ${date(nyDay(plan!.why_at))}` });
  if (plan?.then_do.trim()) quote.push({ text: plan.then_do.trim(), label: "What you said you will do when something happens" });
  return {
    title, quote, says: quote.length ? undefined : `You have not written anything about ${s} yet.`,
    lines: trade ? [{ label: "First purchase in your report", text: date(trade.date), sub: trade.price ? `${shares(trade.shares)} at ${usd(trade.price, 2)}` : undefined }] : [], links: [{ text: quote.length ? "Open your plan" : "Write it down now", href: chart(s) }],
  };
}

async function decided(m: Member, stock: string | null): Promise<Answer> {
  const log = await readLog(m, stock), spy = await getPast("SPY"), title = `Your decisions${stock ? ` on ${stock}` : ""}`;
  if (!spy) throw new Error("no S&P 500 prices");
  const symbols = [...new Set(log.filter((r) => r.kind === "decision").map((r) => r.symbol))].slice(0, MOST), pasts = await each(symbols, getPast), all = lookBack(log, new Map(symbols.map((s, i) => [s, pasts[i]])), spy);
  if (!all.length) return { title, says: "You have not recorded a decision yet. You can do that in the plan of a stock." };
  const hidden = all.filter(asks).length;
  return {
    title, big: { text: String(all.length), label: all.length === 1 ? "decision recorded" : "decisions recorded" },
    // the page keeps what happened from them until they have answered its question, and so do we
    lines: all.slice(0, 10).map((d) => ({ stock: d.s, label: `${d.s}: ${d.what}`, text: d.ready && !asks(d) && d.moved ? moved(d.moved.you) : d.ready && asks(d) ? "look back first" : "too early", sub: `${date(nyDay(d.at))}${d.ready && !asks(d) && d.moved ? `, S&P 500 ${moved(d.moved.index)}` : ""}${d.reason ? `. “${d.reason.length > 90 ? `${d.reason.slice(0, 88)}…` : d.reason}”` : ""}` })),
    notes: [...(all.length > 10 ? [`Only the newest 10 of ${all.length} are listed.`] : []), ...(hidden ? [`What came of ${hidden} is hidden until you have looked back on ${hidden === 1 ? "it" : "them"}.`] : []), "Only decisions you recorded yourself. Trades from a report are kept apart, because we do not know the reasons for them."], links: [{ text: "Look back on them", href: "#decided" }],
  };
}

async function reports(m: Member, stock: string | null): Promise<Answer> {
  const { holdings } = await loadHoldings(m.db, m.userId), list = stock ? [stock] : [...new Set([...holdings.map((h) => h.s), ...(await readPlans(m)).map((p) => p.symbol)])].filter((s) => TICKER_RE.test(s) && !s.endsWith("-USD")).slice(0, 200), title = stock ? `Next report of ${stock}` : "Your stocks that report next";
  if (!list.length) return EMPTY(title);
  const found = (await fetchReportsOf(list, today(), later(today(), 100))).filter((r) => r.actual === null), next = [...new Map(found.toReversed().map((r) => [r.s, r])).values()].sort((a, b) => a.day.localeCompare(b.day) || a.s.localeCompare(b.s));
  if (!next.length) return { title, says: "We found no date in the next three months." };
  const days = Math.round((Date.parse(next[0].day) - Date.parse(today())) / DAY);
  return {
    title, big: { text: date(next[0].day), label: `${next[0].s}, ${days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`}` },
    lines: next.slice(stock ? 1 : 0, 20).map((r) => ({ stock: r.s, label: r.s, text: date(r.day), sub: r.when === "before" ? "before the market opens" : r.when === "after" ? "after the market closes" : undefined })),
    notes: ["Dates come from the earnings calendar of Yahoo Finance. Until a company confirms one, it can still move.", ...(!stock && list.length > next.length ? [`No date yet for ${listed(list.filter((s) => !next.some((r) => r.s === s)))}. Funds do not report earnings.`] : [])],
    links: [{ text: "All events", href: "/events" }],
  };
}

async function alert(m: Member, x: Sorted): Promise<Answer> {
  const title = "Set an alert", s = x.stock;
  if (!s || !x.watch || !x.value) {
    const lack = !s ? "which stock" : x.need === "percent" ? "below which percentage" : x.need === "price" ? "at which price" : "whether it is for a rise or a fall";
    return { title, says: `Tell us ${lack}. For example: “Alert me when ${s ?? "NVDA"} falls below ${x.watch === "sales" || x.need === "percent" ? "15% sales growth" : "$150"}”. We never fill in a number for you.` };
  }
  const value = clean(x.watch, x.value);
  if (value === null) return { title, says: "We could not read that number. Try it once more." };
  const old = await readWatch(m, s, x.watch), say = (v: string) => (x.watch === "sales" ? `sales of ${s} grow less than ${v}% in a report` : `${s} ends a day ${x.watch} ${usd(Number(v), Number(v) % 1 ? 2 : 0)}`);
  return { title, big: { text: x.watch === "sales" ? `Below ${value}%` : `${cap(x.watch)} ${usd(Number(value), Number(value) % 1 ? 2 : 0)}`, label: x.watch === "sales" ? `sales growth of ${s}, checked in each report` : `${s}, checked at the end of each trading day` }, confirm: { stock: s, kind: x.watch, value, text: `When ${say(value)}`, ...(old && old !== value ? { old: `It replaces the one you have: when ${say(old)}.` } : {}) } };
}

const FIXED: Record<"advice" | "forecast" | "research" | "unknown", (s: string | null) => Answer> = {
  advice: (s) => ({
    title: "That one is yours to decide", says: "We don’t say what to buy, sell or hold, at what price, or what suits you. We can show you your own numbers and notes.",
    links: [...(s ? [{ text: `What you own of ${s}`, href: `?What do I own of ${s}` }, { text: `What you wrote about ${s}`, href: `?Why did I buy ${s}` }, { text: `Research on ${s}`, href: chart(s) }] : [{ text: "Your largest holdings", href: "?Show my ten largest holdings" }, { text: "How rough could it get?", href: "#rough" }])],
  }),
  forecast: (s) => ({ title: "Nobody can tell you that", says: "We don’t predict prices. Charts shows how far a stock usually moves, and how often that was right.", links: [{ text: s ? `Open ${s} on Charts` : "Open Charts", href: s ? chart(s) : "/charts" }] }),
  research: (s) => ({ title: "That is general research", says: "It is the same for every member, so it is on Charts and not mixed with your own records.", links: [{ text: s ? `Open ${s} on Charts` : "Open Charts", href: s ? chart(s) : "/charts" }] }),
  unknown: () => ({ title: "We did not get that one", says: "This works with your own stocks, trades and notes. Try one of these:" }),
};
const PLACE = {
  week: { title: "What changed in your stocks", says: "It is on this page, under “What changed”.", links: [{ text: "Show the last days", href: "#since" }] },
  rough: { title: "If the whole market falls", says: "It is on this page, worked out for your own mix of stocks.", links: [{ text: "How rough could it get?", href: "#rough" }] },
  export: { title: "Your data as a file", says: "Everything saved with your account: stocks, trades, plans, notes and decisions.", links: [{ text: "Download my data", href: "/account/data" }] },
} satisfies Record<string, Answer>;

/** Answers one question of the signed-in member. Throws when something it needs could not be loaded. */
export async function answerOf(m: Member, question: string): Promise<{ answer: Answer; to: Sorted["to"] }> {
  const [{ names }, { holdings, failed }, plans] = await Promise.all([getFundFile(), loadHoldings(m.db, m.userId), readPlans(m)]);
  if (failed) throw new Error("could not read their stocks");
  const x = sort(question, names, [...new Set([...holdings.map((h) => h.s), ...plans.map((p) => p.symbol)])]), s = x.stock;
  const which = (what: string): Answer => ({ title: "Which stock?", says: `Add its name or ticker, such as “${what}”.` });
  const get = async (): Promise<Answer> => {
    switch (x.to) {
      case "advice": case "forecast": case "research": case "unknown": return FIXED[x.to](s);
      case "week": case "rough": case "export": return PLACE[x.to];
      case "largest": return largest(m);
      case "worth": return worth(m);
      case "company": return s ? company(m, s) : which("How much NVDA do I own?");
      case "group": return group(m, x.group!);
      case "whatif": return x.percent && (x.group || s) ? whatIf(m, { group: x.group, stock: s, percent: x.percent }) : { title: "Which stocks?", says: "Name an industry or one stock, such as “What if chip stocks fell 20%?”" };
      case "trades": return trades(m, x);
      case "compare": return compare(m);
      case "difference": return difference(m, x.days ?? 30);
      case "notes": return s ? notes(m, s) : which("Why did I buy NVDA?");
      case "decisions": return decided(m, s);
      case "reports": return reports(m, s);
      case "alert": return alert(m, x);
    }
  };
  return { answer: await get(), to: x.to };
}
