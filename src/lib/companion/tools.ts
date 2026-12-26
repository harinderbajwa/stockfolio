import "server-only";
import type { Known } from "@/lib/known";
import { companyWarnings } from "@/lib/chart-rules/company";
import { readConflict } from "@/lib/chart-rules/conflict";
import { FUND_LIST, groupFor, nameOfGroup } from "@/lib/chart-rules/group";
import { reportMove } from "@/lib/chart-rules/means";
import { getCompanyFigures, getCompanyRating } from "@/lib/company-rating";
import { readBriefing } from "@/lib/briefing";
import { getFilings } from "@/lib/filings";
import { getFundFile } from "@/lib/fund-file";
import { asRole, type RoleId } from "@/lib/hold";
import { loadHoldings } from "@/lib/holdings";
import { knownNow, readKnown } from "@/lib/known";
import { asks, later, lookBack, nyDay } from "@/lib/look-back";
import { SURE } from "@/lib/plans";
import { sumUp } from "@/lib/portfolio";
import { getDaily, getPast } from "@/lib/prices";
import { factsBefore, rebuild, roleThen } from "@/lib/rebuild";
import { Prices, type Past } from "@/lib/results";
import { getSimilar } from "@/lib/similar";
import { fetchIndustry, fetchQuotes, fetchReportsOf, TICKER_RE } from "@/lib/yahoo";
import { collect, share, usd, type Input, type Result } from "./facts";
import { lastBought, readHits, readLog, readPlan, readTrades, type Member } from "./member";

// The functions of the research companion, and all it can do. Each one reads and none of them writes. None takes a
// query, a web address or a member: whose records it reads comes from the session. What it is asked for is checked
// against `inputs` first. The descriptions are what an AI will choose by.

const YAHOO = "Yahoo Finance prices", CALENDAR = "Yahoo Finance earnings calendar", OURS = "Our research", OWN = "Your holdings";
const PERIODS = [7, 30, 91, 365], KINDS = ["buy", "sell", "keep", "wait"], AT_ONCE = 8, MOST = 60, LISTED = 10;

type Field = { type: "string"; description: string; pattern?: string; enum?: string[] } | { type: "integer"; description: string; minimum?: number; maximum?: number; enum?: number[] };
type Tool = { name: string; description: string; inputs: Partial<Record<keyof Input, Field>>; needs: (keyof Input)[]; run: (m: Member, x: Input) => Promise<Result> };

const STOCK: Field = { type: "string", pattern: TICKER_RE.source, description: "A ticker, such as NVDA" };
const today = () => nyDay(new Date());

async function each<A, B>(list: A[], run: (a: A) => Promise<B>): Promise<(B | null)[]> {
  const out: (B | null)[] = list.map(() => null);
  let next = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (next < list.length) { const i = next++; out[i] = await run(list[i]).catch(() => null); } }));
  return out;
}

/** What they own with what it is worth now, as parts of the whole. */
async function worths(m: Member, unknown: string[]) {
  const { holdings, failed } = await loadHoldings(m.db, m.userId);
  if (failed) throw new Error("could not read their stocks");
  const known = holdings.filter((h) => TICKER_RE.test(h.s)), quotes: Record<string, { price: number; prev: number | null; fund: boolean }> = {};
  for (let i = 0; i < known.length; i += 20) for (const q of await fetchQuotes(known.slice(i, i + 20).map((h) => h.s))) quotes[q.s] = q;
  const { lines, totals } = sumUp(holdings, quotes), out = lines.filter((l) => l.worth == null).map((l) => l.s);
  if (out.length) unknown.push(`Left out, because we do not know the number of shares or the price: ${out.join(", ")}.`);
  return { lines: lines.filter((l) => l.worth != null), worth: totals.worth, quotes };
}

/** What a company makes up of a holding: all of it, or its part of the fund. From 0 to 1. */
type FundFile = Awaited<ReturnType<typeof getFundFile>>;
const fundOf = (file: FundFile, s: string) => (Object.hasOwn(file.funds, s) ? file.funds[s] : null);
const main = (file: FundFile, s: string) => (Object.hasOwn(file.also, s) ? file.also[s] : s);
const closed = (file: FundFile, lines: { s: string }[], quotes: Record<string, { fund: boolean }>) => lines.filter((l) => quotes[l.s]?.fund && !fundOf(file, l.s)).map((l) => l.s);

async function whyBought(m: Member, { stock }: Input): Promise<Result> {
  const s = stock!, out = collect(`Why you bought ${s}`), [log, plan] = await Promise.all([readLog(m, s), readPlan(m, s)]), bought = await lastBought(m, s, log);
  const reason = bought && log.findLast((r) => r.kind === "reason" && nyDay(r.at) <= bought.day);
  if (bought?.row) {
    out.quote(s, "reason", "Your reason when you decided", bought.row.why || reason?.text, bought.day);
    out.say(s, "sure", "How sure you were", bought.row.sure && SURE[bought.row.sure], "Your own notes", bought.day);
  } else if (reason) out.quote(s, "reason", "Your reason at the time", reason.text, nyDay(reason.at));
  if (bought) out.say(s, "bought", bought.row ? "You recorded a purchase" : "Your last purchase in the report you uploaded", `${bought.day}${bought.price ? ` at ${usd(bought.price)}` : ""}`, bought.row ? "Your own notes" : "Your uploaded report", bought.day);
  const first = out.result().facts.find((f) => f.quote)?.text;
  if (plan?.why.trim() && plan.why.trim() !== first) out.quote(s, "now", "Your reason as it stands today", plan.why, nyDay(plan.why_at));
  out.quote(s, "then", "What you said you would do", plan?.then_do, null);
  if (!bought) out.unknown.push(`We have no record of you buying ${s}.`);
  if (!first) out.unknown.push(`You did not write down why at the time, and we can’t tell from the trade itself.`);
  return out.result();
}

const slug = (label: string) => label.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");

async function changedSince(m: Member, { stock }: Input): Promise<Result> {
  const s = stock!, out = collect(`What changed for ${s} since you bought it`), bought = await lastBought(m, s, await readLog(m, s));
  if (!bought) { out.unknown.push(`We have no record of you buying ${s}, so there is no day to compare with.`); return out.result(); }
  const { day, row, price } = bought, hold: RoleId = asRole(row?.hold_for) ?? "medium";
  // The record of someone who looks at days or weeks reads other candles than we can still get, so both sides are made again the same way.
  const kept = row && roleThen(hold) === hold ? readKnown(row.facts) : null;
  const [then, now, rating, past, spyPast] = await Promise.all([kept ?? rebuild(s, day, price, hold), factsBefore(s, today(), null, hold), kept ? getCompanyRating(s) : null, getPast(s), getPast("SPY")]);
  out.say(s, "day", "You bought it on", day, row ? "Your own notes" : "Your uploaded report", day);
  if (past && spyPast) {
    const own = new Prices(past), spy = new Prices(spyPast), to = spy.last, since = (p: Prices) => { const a = p.close(day), b = p.close(to); return a && b ? (b + p.dividends(day, to)) / a - 1 : null; };
    if (to > day) { out.move(s, "price", `${s} since that day, with dividends`, since(own), YAHOO, to); out.move(null, "market", "S&P 500 in the same time", since(spy), YAHOO, to); }
  }
  const latest: Known | null = now && knownNow({ ...now.x, rating } as unknown as Parameters<typeof knownNow>[0]);
  if (!then || !latest) out.unknown.push(!then ? "We could not put back what was known when you bought it." : "We could not load what is known today.");
  else {
    let same = 0;
    for (const a of then.points) {
      const b = latest.points.find((p) => p.label === a.label);
      if (!b || a.state === "unknown" || b.state === "unknown") { if (b) out.unknown.push(`We can’t compare “${a.label}”: ${a.state === "unknown" ? "it was not known then" : "it is not known now"}.`); continue; }
      const id = slug(a.label), figures = a.used.flatMap(([k, v]) => { const w = b.used.find(([x]) => x === k)?.[1]; return w && w !== v ? [[k, v, w]] : []; });
      if (a.tile === b.tile && !figures.length) { same++; continue; }
      out.say(s, `then.${id}`, `${a.label}, then`, a.tile, OURS, day); out.say(s, `now.${id}`, `${a.label}, now`, b.tile, OURS, today());
      if (a.label === "The company" || a.label === "Last report") for (const [k, v, w] of figures) { out.say(s, `then.${id}.${slug(k)}`, `${k}, then`, v, OURS, day); out.say(s, `now.${id}.${slug(k)}`, `${k}, now`, w, OURS, today()); }
    }
    if (same) out.say(s, "same", "Points that read the same as then", String(same), OURS, today());
    if (then.rebuilt) out.unknown.push("What was known then is made again today from what was public that day. It is not a record of what you saw.");
  }
  if (now?.failed.length) out.unknown.push(`Could not load right now: ${now.failed.join(", ")}.`);
  return out.result();
}

async function against(m: Member, { stock }: Input): Promise<Result> {
  const s = stock!, out = collect(`What speaks against owning ${s}`);
  const [plan, hits, now, rating] = await Promise.all([readPlan(m, s), readHits(m, s), factsBefore(s, today(), null, "medium"), getCompanyRating(s)]);
  out.quote(s, "reason", "Your reason", plan?.why, plan ? nyDay(plan.why_at) : null);
  if (!plan?.why.trim()) out.unknown.push("You have not written down a reason, so this is not matched to one.");
  hits.forEach((h, i) => out.say(s, `watch-${i + 1}`, "Your plan asked to hear about this", h.hit_text, "Your plan", nyDay(h.hit_at!)));
  if (now) {
    for (const p of knownNow({ ...now.x, rating } as unknown as Parameters<typeof knownNow>[0]).points) if (p.state === "look") out.say(s, slug(p.label), p.label, p.tile, OURS, today());
    const pairs = readConflict({ ...now.x, compared: rating })?.pairs ?? [];
    pairs.forEach((p, i) => out.say(s, `apart-${i + 1}`, "Two facts that point different ways", `${p.a.text}, but ${p.b.text[0].toLowerCase()}${p.b.text.slice(1)}`, OURS, today()));
    if (now.failed.length) out.unknown.push(`Could not load right now: ${now.failed.join(", ")}.`);
  } else out.unknown.push(`We have no prices for ${s}.`);
  if (rating?.letter) companyWarnings(rating).forEach((w: string, i: number) => out.say(s, `warning-${i + 1}`, "From its reports", w, "SEC filings", rating.end));
  if (out.result().facts.every((f) => f.quote)) out.unknown.push("We found nothing against it in what we check. That does not mean there is nothing.");
  out.unknown.push("We do not read what managers said, lawsuits, or what rivals plan.");
  return out.result();
}

async function againstMarket(m: Member, { days = 30 }: Input): Promise<Result> {
  const out = collect(`Your stocks and the S&P 500 over ${days} days`), { holdings, failed } = await loadHoldings(m.db, m.userId);
  if (failed) throw new Error("could not read their stocks");
  const listed = holdings.filter((h) => TICKER_RE.test(h.s)), list = listed.filter((h) => h.shares).slice(0, MOST), spyPast = await getPast("SPY");
  if (!spyPast) throw new Error("no S&P 500 prices");
  const spy = new Prices(spyPast), to = spy.last, from = later(to, -days), pasts = await each(list, (h) => getPast(h.s));
  const back = (p: Prices) => { const a = p.close(from), b = p.close(to); return a && b ? { a, move: (b + p.dividends(from, to)) / a - 1 } : null; };
  const read = list.map((h, i) => { const r = pasts[i] && back(new Prices(pasts[i] as Past)); return r ? { s: h.s, put: r.a * h.shares!, move: r.move } : null; }), rows = read.filter((r) => r !== null);
  const total = rows.reduce((t, r) => t + r.put, 0), index = back(spy)?.move, left = [...listed.filter((h) => !h.shares).map((h) => h.s), ...list.filter((_, i) => !read[i]).map((h) => h.s)];
  if (left.length) out.unknown.push(`Left out, because we do not know the number of shares or have no price: ${left.join(", ")}.`);
  if (!total || index == null) { out.unknown.push("There is nothing to add up yet."); return out.result(); }
  const you = rows.reduce((t, r) => t + r.put * r.move, 0) / total;
  out.move(null, "you", "Your stocks", you, YAHOO, to); out.move(null, "market", "S&P 500", index, YAHOO, to); out.points(null, "gap", "Your stocks next to the S&P 500", you - index, YAHOO, to);
  // each holding's part of the gap: its weight times how far it went apart. Together they are the whole gap.
  for (const r of rows.map((r) => ({ ...r, part: r.put / total, gap: (r.put / total) * (r.move - index) })).sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap)).slice(0, 5)) {
    out.say(r.s, "part", `${r.s}, part of your money at the start`, share(r.part), OWN, from);
    out.move(r.s, "move", `${r.s} itself`, r.move, YAHOO, to);
    out.points(r.s, "gap", `What ${r.s} did to the difference`, r.gap, OWN, to);
  }
  out.unknown.push("This takes the shares you have today as if you had them all that time. Trades in between are not counted.");
  return out.result();
}

async function exposure(m: Member, { stock }: Input): Promise<Result> {
  const s = stock!, out = collect(`How much of your money is in ${s}`), [file, { lines, worth, quotes }] = await Promise.all([getFundFile(), worths(m, out.unknown)]), own = main(file, s);
  if (fundOf(file, s)) out.unknown.push(`${s} is a fund. This counts only the fund itself.`);
  let direct = 0, through = 0;
  const funds: { s: string; percent: number; money: number; day: string }[] = [];
  for (const l of lines) {
    if (main(file, l.s) === own) direct += l.worth!;
    const f = fundOf(file, l.s), percent = f?.in[own];
    if (f && percent) { const money = (l.worth! * percent) / 100; through += money; funds.push({ s: l.s, percent, money, day: f.day }); }
  }
  if (!worth) { out.unknown.push("You have no stocks with a known worth here yet."); return out.result(); }
  const say = (id: string, label: string, v: number, source: string) => out.say(s, id, label, `${share(v / worth)}, ${usd(v, 0)}`, source, today());
  say("total", `${s} in all`, direct + through, OWN); say("direct", "In its own shares", direct, OWN); say("through", "Inside your funds", through, "Fund reports to the SEC");
  for (const f of funds.sort((a, b) => b.money - a.money).slice(0, LISTED)) out.say(f.s, "holds", `${f.s} holds ${s}`, `${share(f.percent / 100)} of the fund, ${usd(f.money, 0)} of yours`, "Fund report to the SEC", f.day);
  const shut = closed(file, lines, quotes);
  if (shut.length) out.unknown.push(`We have no list of what is inside ${shut.join(", ")}.`);
  if (funds.length) out.unknown.push("Funds report what they hold with a delay, so it may have changed since.");
  return out.result();
}

async function pastDecisions(m: Member, { stock, kind }: Input): Promise<Result> {
  const out = collect(`Your ${kind ? `“${kind}” ` : ""}decisions${stock ? ` on ${stock}` : ""}`), log = await readLog(m, stock), spy = await getPast("SPY");
  if (!spy) throw new Error("no S&P 500 prices");
  const is = { buy: ["Buy it", "Buy more"], sell: ["Sell some", "Sell all"], keep: ["Keep it"], wait: ["Not yet", "Don’t buy"] }[kind ?? ""], picked = new Set(log.filter((r) => r.kind === "decision" && (!is || is.includes(r.text))).map((r) => r.symbol));
  const symbols = [...picked].slice(0, MOST), pasts = await each(symbols, getPast), all = lookBack(log, new Map(symbols.map((s, i) => [s, pasts[i]])), spy).filter((d) => !is || is.includes(d.what));
  out.say(null, "count", "Decisions you recorded", String(all.length), "Your own notes");
  let hidden = 0;
  all.slice(0, LISTED).forEach((d) => {
    const id = `d${d.id}`, day = nyDay(d.at);
    out.say(d.s, id, `${d.s} on ${day}`, `${d.what}${d.price ? ` at ${usd(d.price)}` : ""}`, "Your own notes", day);
    out.quote(d.s, `${id}.reason`, "Your reason", d.reason, day);
    if (!d.ready) return;
    if (asks(d)) { hidden++; return; } // the page keeps what happened from them until they have answered, and so do we
    out.move(d.s, `${id}.price`, `${d.s} until ${d.due}`, d.moved?.you, YAHOO, d.due); out.move(d.s, `${id}.market`, "S&P 500 in the same time", d.moved?.index, YAHOO, d.due);
    out.say(d.s, `${id}.held`, "Did your reason turn out to be true?", d.held, "Your own answer", d.due);
  });
  if (all.length > LISTED) out.unknown.push(`Only the newest ${LISTED} are listed.`);
  if (hidden) out.unknown.push(`What came of ${hidden} of them is hidden until you answer the question about it under “Your decisions” on Portfolio.`);
  const old = (await readTrades(m)).filter((t) => (!stock || t.s === stock) && (!kind || t.kind === kind)).length;
  if (old) out.unknown.push(`Your uploaded report has ${old} more ${old === 1 ? "trade" : "trades"}. We do not know the reasons for them, so they are not counted here.`);
  return out.result();
}

async function similarCases(_: Member, { stock }: Input): Promise<Result> {
  const s = stock!, out = collect(`Companies that looked like ${s} does today`), got = await getSimilar(s), SOURCE = "SEC filings and past prices";
  if (!got) { out.unknown.push(`We can’t compare ${s}. That needs a US company with a rating and a year of prices.`); return out.result(); }
  const a = got.all, span = `${got.from} to ${got.to}`;
  out.say(s, "found", `Similar cases, ${span}`, String(a.found), SOURCE); out.say(s, "priced", "Of these, with a known price a year later", String(a.priced), SOURCE);
  out.say(s, "rose", "Of those, higher a year later", String(a.rose), SOURCE); out.say(s, "beat", "Of those, ahead of the S&P 500", String(a.beat), SOURCE);
  out.move(s, "middle", "The middle one after a year", a.middle / 100, SOURCE); out.move(s, "index", "S&P 500, the middle year", a.index / 100, SOURCE);
  out.say(s, "soon", "Bought, failed or gone within a year", String(got.soon), SOURCE);
  out.unknown.push("We have not measured how long companies took to get back to an old high.", "In our test, how similar companies did said nothing dependable about how the stock itself did.");
  return out.result();
}

async function lastReport(_: Member, { stock }: Input): Promise<Result> {
  const s = stock!, out = collect(`The last report of ${s}`), report = (await fetchReportsOf([s], later(today(), -120), today())).findLast((r) => r.actual !== null);
  if (!report) { out.unknown.push("We found no report from the last four months."); return out.result(); }
  const about = await fetchIndustry(s).catch(() => null), group = about && groupFor(about.sector, about.industry), cik = (await getCompanyFigures(s))?.cik;
  const bars = async (x: string) => (await getDaily(x)).rows.map((r) => ({ t: r[0], c: r[4] }));
  const [daily, market, fund, filings] = await Promise.all([bars(s), bars("SPY"), group ? bars(group.fund).catch(() => null) : null, cik ? getFilings(cik).then((f) => f.filings).catch(() => null) : null]);
  const r = reportMove({ daily, market, fund, info: { report, filings, group } } as unknown as Parameters<typeof reportMove>[0]), each = (v: number) => (v < 0 ? `a loss of ${usd(-v)}` : usd(v));
  out.say(s, "day", "It reported on", report.day, CALENDAR, report.day); out.say(s, "earned", "Profit per share", each(report.actual!), CALENDAR, report.day);
  if (report.expected != null) out.say(s, "expected", "What analysts expected", each(report.expected), CALENDAR, report.day); else out.unknown.push("We have no forecast to compare it with.");
  const to = r.a?.after?.t ?? null;
  out.move(s, "move", `${s}, from the last close before to the first one after`, r.own, YAHOO, to); out.move(null, "market", "S&P 500 on the same days", r.spy, YAHOO, to);
  if (group) out.move(group.fund, "move", `${group.name[0].toUpperCase()}${group.name.slice(1)} on the same days`, r.grp, YAHOO, to);
  if (r.own == null) out.unknown.push("The market has not closed since, so we can’t show how the price took it.");
  out.unknown.push("We can’t say why the price moved. What the company said about the coming quarters counts too, and we do not read that here.");
  return out.result();
}

const GROUPS = FUND_LIST.filter((f) => !["KCE", "PEJ", "REZ", "REM"].includes(f)); // no report of these four yet

async function whatIf(m: Member, { group, percent }: Input): Promise<Result> {
  const fund = group!, name = nameOfGroup(fund)!, by = percent! / 100, out = collect(`If ${name} ${by < 0 ? "fell" : "rose"} ${Math.abs(percent!)}%`), [file, { lines, worth, quotes }] = await Promise.all([getFundFile(), worths(m, out.unknown)]), set = file.funds[fund];
  if (!set) throw new Error(`no report of ${fund}`);
  if (!worth) { out.unknown.push("You have no stocks with a known worth here yet."); return out.result(); }
  const inside = lines.map((l) => {
    const f = fundOf(file, l.s), part = f ? Object.entries(f.in).reduce((t, [c, p]) => t + (Object.hasOwn(set.in, c) ? p : 0), 0) / 100 : Object.hasOwn(set.in, main(file, l.s)) ? 1 : 0;
    return { s: l.s, part, money: l.worth! * part };
  }).filter((x) => x.money > 0).sort((a, b) => b.money - a.money), money = inside.reduce((t, x) => t + x.money, 0);
  out.say(null, "in", `Your money in ${name}, also inside funds`, `${share(money / worth)}, ${usd(money, 0)}`, "Your holdings and fund reports to the SEC", today());
  out.move(null, "change", "All your stocks together, from this alone", (money * by) / worth, "Your holdings and fund reports to the SEC", today());
  out.say(null, "dollars", "In dollars", `${usd(Math.abs(money * by), 0)} ${by < 0 ? "less" : "more"}`, "Your holdings and fund reports to the SEC", today());
  for (const x of inside.slice(0, LISTED)) out.say(x.s, "part", x.part === 1 ? `${x.s} counts in full` : `Part of ${x.s} that counts`, `${share(x.part)}, ${usd(x.money, 0)}`, "Fund report to the SEC", set.day);
  out.unknown.push(`This is only arithmetic: every one of these companies moves ${Math.abs(percent!)}%, and nothing else moves. In a real fall other stocks usually move too.`, `“${name[0].toUpperCase()}${name.slice(1)}” here means the companies in the fund ${fund} on ${set.day}.`);
  const shut = closed(file, lines, quotes);
  if (shut.length) out.unknown.push(`We have no list of what is inside ${shut.join(", ")}.`);
  return out.result();
}

async function thisWeek(m: Member): Promise<Result> {
  const out = collect("What changed in your stocks in the last 7 days"), { briefing: b } = await readBriefing(m.db, m.userId, { days: 7 });
  if (!b) { out.unknown.push("You have no stocks or plans here yet."); return out.result(); }
  out.move(null, "market", "S&P 500", b.market, YAHOO, today());
  for (const x of b.changed) {
    x.changes.forEach((c, i) => out.say(x.s, `change-${i + 1}`, x.s, c.more ? `${c.text}. ${c.more}` : c.text, c.source?.name ?? (c.kind === "price" ? YAHOO : "Your plan"), today()));
    out.move(x.s, "move", `${x.s}, price`, x.move, YAHOO, today()); out.quote(x.s, "reason", "Your reason", x.why, null);
  }
  out.say(null, "same", "Checked, and nothing of note", b.same.map((x) => x.s).join(", "), OURS, today());
  out.say(null, "along", "Moved with the whole market", b.along.map((x) => x.s).join(", "), OURS, today());
  for (const c of b.coming) out.say(c.s, "next", `${c.s} reports on`, c.day, CALENDAR, c.day);
  for (const g of b.gaps) out.unknown.push(`We could not check ${g.what} of ${g.stocks.join(", ")}.`);
  if (b.noFilings.length) out.unknown.push(`We do not read SEC filings of ${b.noFilings.join(", ")}.`);
  if (b.skipped) out.unknown.push(`${b.skipped} more ${b.skipped === 1 ? "stock was" : "stocks were"} not checked.`);
  return out.result();
}

export const TOOLS: readonly Tool[] = [
  { name: "why_bought", description: "The member's own reason for buying a stock, as they wrote it down at the time, and as it stands now.", inputs: { stock: STOCK }, needs: ["stock"], run: whyBought },
  { name: "changed_since", description: "What was known about a stock when the member last bought it, next to what is known now.", inputs: { stock: STOCK }, needs: ["stock"], run: changedSince },
  { name: "against", description: "Facts that speak against owning a stock, beside the member's own reason.", inputs: { stock: STOCK }, needs: ["stock"], run: against },
  { name: "against_market", description: "How the member's stocks did next to the S&P 500, and which ones made the difference.", inputs: { days: { type: "integer", enum: PERIODS, description: "How many days back. 30 when they do not say" } }, needs: [], run: againstMarket },
  { name: "exposure", description: "How much of the member's money is in one company, in its own shares and inside their funds.", inputs: { stock: STOCK }, needs: ["stock"], run: exposure },
  { name: "past_decisions", description: "Decisions the member recorded before, with their reasons and what came of them.", inputs: { stock: STOCK, kind: { type: "string", enum: KINDS, description: "Only decisions of this kind" } }, needs: [], run: pastDecisions },
  { name: "similar_cases", description: "Past companies whose reports looked most like this one's, and what their prices did over the next year.", inputs: { stock: STOCK }, needs: ["stock"], run: similarCases },
  { name: "last_report", description: "The last earnings report of a company and how its price moved on it.", inputs: { stock: STOCK }, needs: ["stock"], run: lastReport },
  {
    name: "what_if", description: `Arithmetic on the member's own scenario: what they own if one industry moves by a percentage. Industries: ${GROUPS.map((f) => `${f} ${nameOfGroup(f)}`).join(", ")}.`,
    inputs: { group: { type: "string", enum: GROUPS, description: "The fund that stands for the industry" }, percent: { type: "integer", minimum: -95, maximum: 100, description: "The move they ask about. Below 0 for a fall" } }, needs: ["group", "percent"], run: whatIf,
  },
  { name: "this_week", description: "What changed in the member's stocks in the last 7 days.", inputs: {}, needs: [], run: thisWeek },
];

/** What is wrong with an input, or null. Anything we did not ask for is refused, such as another member's id. */
export function wrong(tool: Pick<Tool, "inputs" | "needs">, x: unknown): string | null {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return "The input must be an object.";
  for (const [k, v] of Object.entries(x)) {
    const f = Object.hasOwn(tool.inputs, k) ? tool.inputs[k as keyof Input]! : null;
    if (!f) return `There is no input called ${k.slice(0, 40)}.`;
    if (f.type === "string" ? typeof v !== "string" || v.length > 40 || (f.pattern && !new RegExp(f.pattern).test(v)) || (f.enum && !f.enum.includes(v))
      : !Number.isInteger(v) || (f.enum && !f.enum.includes(v as number)) || (v as number) < (f.minimum ?? -Infinity) || (v as number) > (f.maximum ?? Infinity) || (k === "percent" && v === 0)) return `${k} is not one we can use.`;
  }
  const missing = tool.needs.find((k) => !Object.hasOwn(x, k));
  return missing ? `${missing} is missing.` : null;
}

export type Ran = { ok: true; result: Result } | { ok: false; why: string };
/** The only way in. An unknown name or input runs nothing, and an error says nothing about what is behind it. */
export async function runTool(member: Member, name: string, input: unknown): Promise<Ran> {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { ok: false, why: "There is no such function." };
  const bad = wrong(tool, input);
  if (bad) return { ok: false, why: bad };
  try {
    return { ok: true, result: await tool.run(member, input as Input) };
  } catch (e) {
    console.error(`companion ${name}:`, e instanceof Error ? e.message : e);
    return { ok: false, why: "We could not load this right now." };
  }
}
