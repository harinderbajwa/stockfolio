// "What this means for you": everything the page says about one stock, line by line, each with the numbers
// behind it, the rule, how the rule did when we tested it, and what we don't know. It only brings together
// what other files work out. It never predicts, never names a cause and never says to sell.
// Pure functions, no I/O.
import { GROUP_TEST, shareInWords } from './group.js';
import { RISK_TEST } from './risk.js';
import { COMPANY_TEST } from './company.js';
import { EVENT_TEST } from './events.js';
import { PERIOD, WARNING_CAVEAT } from './plain.js';
import { around } from './effects.js';
import { isFiller, matchMoves, partOfDay, RESULTS } from './timing.js';

const percent = v => `${(Math.abs(v) * 100).toFixed(Math.abs(v) < 0.0995 ? 1 : 0)}%`;
const moved = v => Math.abs(v) < 0.0005 ? 'did not move' : `${v < 0 ? 'fell' : 'rose'} ${percent(v)}`;
const upDown = v => Math.abs(v) < 0.0005 ? 'level' : `${v < 0 ? 'down' : 'up'} ${percent(v)}`;
const date = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const clock = at => new Date(at * 1000).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }) + ' ET';
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
/** $540 million, $1.9 billion */
export function dollars(v) {
  const a = Math.abs(v), [n, word] = a >= 999.5e9 ? [a / 1e12, ' trillion'] : a >= 999.5e6 ? [a / 1e9, ' billion'] : a >= 999.5e3 ? [a / 1e6, ' million'] : [a, ''];
  return `${v < 0 ? '−' : ''}$${n.toLocaleString('en-US', { maximumFractionDigits: word && n < 100 ? 1 : 0 })}${word}`;
}
const perShare = v => `${v < 0 ? '−' : ''}$${Math.abs(v).toFixed(2)}`;

const TESTED = { word: 'Tested', ok: true }, UNTESTED = { word: 'Not tested', ok: false }, FACT = { word: 'Fact, with source', ok: true }, YOURS = { word: 'Your numbers', ok: true }, RULE = { word: 'Our rule', ok: true };
/** @param {string} sym */
const yahoo = sym => ({ name: `${sym} prices at Yahoo Finance`, url: `https://finance.yahoo.com/quote/${encodeURIComponent(sym)}/history/` });
const sec = cik => ({ name: 'Its reports at the SEC', url: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${encodeURIComponent(cik)}&type=10-&count=40` });

/** What we do not have, so that nobody takes its absence for an answer. */
export const NOT_USED = 'Analyst ratings and price targets, bets against the stock, insider buying and selling, option prices, and what managers said on the earnings call.';

/**
 * @typedef {{ id: string, head: string, text: string, tag: { word: string, ok: boolean }, used: [string, string][], rule: string, test: string, gap: string, links: { name: string, url: string }[] }} Line
 */

/** `plain` leaves out everything about what to do: members write their own plan then (src/lib/plans.ts). */
function trendLine({ sym, L, A, bias, now, exact, plain }) {
  const S = L.side, period = PERIOD[L.role], long = L.role === 'medium' || L.role === 'long', none = L.state === 'no-data';
  // an owner is also told when the price fell through the level that held it up, or came close to one where it turned back before
  const broke = A?.key === 'warn' && S >= 0, turn = A?.key === 'trim', warns = S < 0 || broke;
  const last = type => { const p = bias?.ok ? bias.swings.filter(z => z.type === type).slice(-2).map(z => exact(z.p)) : []; return p.length === 2 && [`Last two ${type === 'H' ? 'highs' : 'lows'}`, p.join(', then ')]; };
  const more = plain ? '' : ', so the chart gives no reason to buy more yet';
  const direction = S > 0 ? 'Its last highs and lows were each higher than the ones before.' : S < 0 ? `Its last highs and lows were each lower than the ones before${more}.` : `It has had no clear direction over ${period}${more}.`;
  return {
    id: 'trend', head: none ? `${sym} is too new to read` : broke ? 'It fell below a price that was holding it up' : S ? `It has been ${S > 0 ? 'rising' : 'falling'} over ${period}` : `It has had no clear direction over ${period}`,
    text: none ? 'There are not enough past prices for the time you plan to hold.' : broke ? `${A.text.replace(WARNING_CAVEAT, '').trim()} That is a reason to check why you own it.`
      : turn ? A.text : S ? direction : `Its last highs and lows point different ways${more}.`,
    tag: !none && long && (S || broke) ? { word: 'Tested, does not predict', ok: false } : UNTESTED, used: [last('H'), last('L'), ['Price now', exact(now)]].filter(Boolean),
    rule: 'We compare the last two highs and the last two lows on the chart. Both higher means rising, both lower means falling, and anything else means no clear direction.',
    test: none ? 'There is nothing to test yet.' : !S && !broke ? 'We have not tested this “no clear direction” answer by itself.' : !long ? 'Not tested for a holding time this short. For longer ones it did not tell where the price goes next.'
      : `We tested it, and it does not predict. On 164 large US stocks from 1995 to 2026, prices did about as well after ${plain ? 'a fall like this as at other times, and after a rise as other stocks did.' : `our ${warns ? 'warnings as at other times' : 'buy signals as other stocks did'}. So it is a reason to look again, nothing more.`}`,
    gap: 'Whether it goes up or down from here. No signal we tested could tell.', links: [yahoo(sym)],
  };
}

function fallLine({ sym, drop, groupState }) {
  const c = drop, g = c.group, since = date(c.since), used = [[`${sym} since ${since}`, upDown(c.stock)], ['S&P 500 (SPY fund)', upDown(c.market)]];
  const links = [yahoo(sym), yahoo('SPY')];
  if (g) { used.push([`${cap(g.name)} (${g.fund} fund)`, upDown(g.move)]); links.push(yahoo(g.fund)); }
  const like = g?.suggested, times = g?.beta != null ? g.beta.toFixed(1) : null;
  if (like != null) used.push([`${sym}’s usual move for each 1% of theirs`, `${times}%`], ['What that alone would suggest', upDown(like)]);
  const T = GROUP_TEST, base = `${sym} ${moved(c.stock)} since its high on ${since}. The S&P 500 ${moved(c.market)}`;
  const theirs = g ? `, and ${g.name} ${moved(g.move)}` : '';
  const suggest = like == null ? '' : like < 0 && g.move < 0 ? ` ${sym} usually moves about ${g.beta >= 0.95 && g.beta < 1.05 ? '' : `${times} times `}as much as they do, so that alone would suggest a fall of about ${percent(like)}.` : ` That does not suggest a fall for ${sym}.`;
  const head = c.kind === 'small' ? 'It is close to its recent high' : c.kind === 'market' ? 'The whole market fell with it' : c.kind === 'group' || c.kind === 'partgroup' ? `${cap(shareInWords(g.share))} of the fall matches ${g.name}`
    : c.kind === 'partly' ? 'The market explains part of the fall' : like != null ? 'Little of the fall matches the market or its industry' : c.market >= -0.002 ? 'The market did not fall with it' : 'The market fell far less';
  return {
    id: 'fall', head, text: c.kind === 'small' ? `${base}${theirs}. There is no real fall to look into.` : `${base}${theirs}.${suggest}`, tag: like != null ? TESTED : g ? { word: 'Fact, not used in the answer', ok: false } : FACT, used,
    rule: like != null ? `We measure how ${sym} moved with the fund of its industry over the year before, and see how much of the fall that alone would suggest. Half or more counts as most of it.`
      : 'We put the fall next to what the market did over the same days. If the market fell at least half as much, we say that it fell with the market.',
    test: like != null ? `Yes, over one month and three. In ${T.falls.toLocaleString('en-US')} past falls of 15% or more, this came closer to the real fall than the S&P 500 did ${T.closer} times in 100. It says nothing about what comes next.`
      : g ? g.tested ? 'There is too little history here to compare it with its industry.' : `No. We tested ${T.funds} industry funds and this was one of the ${T.funds - T.passed} that did not beat the S&P 500 clearly enough. So we show what it did, but we don’t say how much of the fall it stands for.`
        : groupState === 'failed' ? 'We could not load its industry right now, so this only compares it with the market.' : 'This only compares two numbers. We have no fund that follows its industry.',
    gap: `Why ${g ? 'its industry' : 'the market'} moved. Moving together does not prove a cause.`, links,
  };
}

function rangeLine({ sym, now, ride, week, earnings, pos, about, exact }) {
  const n = pos?.owns ? pos.shares : null, T = RISK_TEST;
  return {
    id: 'range', head: `In three months it is likely to be between ${about(ride.low)} and ${about(ride.high)}`,
    text: `That says how far it may move, not which way.${n ? ` Your shares would then be worth ${about(ride.low * n)} to ${about(ride.high * n)}.` : ''}`, tag: TESTED,
    used: [['Price now', exact(now)], ['How bumpy it is', ride.ride.name], week && [week.report ? 'In a week, with an earnings report' : week.sure ? 'In a week' : 'In a week, if no earnings report comes', `${about(week.low)} to ${about(week.high)}`],
      earnings && ['Usual move around an earnings report', `${percent(earnings.usual)}, up or down`], earnings && [`Biggest of its last ${earnings.count}`, percent(earnings.biggest)]].filter(Boolean),
    rule: 'We take the size of its daily moves over the last three months and the last year, and stretch that to three months.',
    test: `Yes. On ${T.stocks} US stocks from ${T.from} to ${T.to}, the price ended inside the range ${T.inside}% of the time. In the 2008 crash it was ${T.crash}%.${week?.report ? ` In weeks with an earnings report it was ${EVENT_TEST.week.report}%.` : ''}`,
    gap: 'News that nobody expects. About 2 times in 10 the price ends outside the range.', links: [{ name: 'How our ranges are doing now', url: '/scorecard' }, yahoo(sym)],
  };
}

function stakeLine({ sym, now, pos, weight, fall, heavy, exact, about }) {
  if (!pos.shares) return {
    id: 'stake', head: 'Add how many shares you own to see what is at stake', text: 'Then we can say what a fall would mean for you in dollars.', tag: YOURS, used: pos.paid ? [['You paid', exact(pos.paid)], ['Price now', exact(now)]] : [['Price now', exact(now)]],
    rule: 'Shares times the price is what they are worth.', test: 'Nothing to test: this is a sum.', gap: 'How many shares you have.', links: [],
  };
  const falls = fall != null && fall <= -0.1; // below that it hardly moved with the market, and the figure would only sound safe
  const worth = pos.shares * now, part = weight && (weight.share < 0.01 ? 'under 1%' : `${Math.round(weight.share * 100)}%`), gain = pos.paid ? (now - pos.paid) * pos.shares : null;
  return {
    id: 'stake', head: part ? `It is ${part} of your stocks${heavy ? ', a lot in one company' : ''}` : `Your shares are worth ${about(worth)}`,
    text: [part ? `Your shares are worth ${about(worth)}${gain == null ? '' : `, ${about(Math.abs(gain))} ${gain < 0 ? 'less' : 'more'} than you paid`}.` : gain == null ? '' : `That is ${about(Math.abs(gain))} ${gain < 0 ? 'less' : 'more'} than you paid.`,
      falls ? `If the whole market fell 20%, ${sym} might fall about ${percent(fall)}, or ${about(-fall * worth)} for you.` : ''].filter(Boolean).join(' '), tag: YOURS,
    used: [['Shares × price', `${pos.shares.toLocaleString('en-US', { maximumFractionDigits: 4 })} × ${exact(now)}`], pos.paid && ['You paid', `${exact(pos.paid)} a share`], part && ['Its part of the stocks you entered', part], fall != null && ['If the market fell 20%', falls ? `about ${percent(fall)} down` : 'can’t say: it hardly moved with the market in the past year']].filter(Boolean),
    rule: 'Above 25% of your stocks in one company, we say it is a lot. The market figure uses how it moved with the S&P 500 over the past year, pulled a third of the way to average.',
    test: 'The market figure was tested on mixes of up to 20 stocks, and was close in 8 of 9 market falls since 1998. For one stock alone it is rougher.',
    gap: 'Your savings, your debts and when you need the money. Those matter more than any signal.', links: [],
  };
}

/** Market value and price against profit at the price now, and growth, from the figures of its reports. */
export function valueFigures(f, now) {
  const worth = f.shares ? f.shares * now : null;
  return {
    worth, pe: worth && f.profit > 0 ? worth / f.profit : null, peNone: f.profit != null && f.profit <= 0,
    growth: f.quarter != null && f.quarterBefore > 0 ? f.quarter / f.quarterBefore - 1 : null, yearGrowth: f.sales != null && f.salesBefore > 0 ? f.sales / f.salesBefore - 1 : null,
  };
}
/** The company numbers as [name, value, note], for the list of key numbers and for the line below. */
export function figureRows(f, now) {
  const v = valueFigures(f, now);
  return [
    v.worth && ['Worth of the whole company', dollars(v.worth), 'all its shares at the price now'],
    v.pe ? ['Price against a year’s profit', `${v.pe >= 1000 ? 'over 1,000' : v.pe.toFixed(v.pe < 20 ? 1 : 0)} times`, 'called the P/E'] : v.peNone && ['Price against a year’s profit', 'none', 'it made a loss, so there is no P/E'],
    f.sales != null && ['Sales, last four quarters', dollars(f.sales), v.yearGrowth == null ? '' : `${upDown(v.yearGrowth)} on the year before`],
    f.quarter != null && ['Sales, newest quarter', dollars(f.quarter), v.growth == null ? '' : `${upDown(v.growth)} on a year ago`],
    f.profit != null && [f.profit < 0 ? 'Loss, last four quarters' : 'Profit, last four quarters', dollars(Math.abs(f.profit)), 'after all costs and taxes'],
    !f.lender && f.cash != null && ['Cash', dollars(f.cash), 'with investments it can sell soon'],
    !f.lender && f.debt != null && ['Debt', f.debt === 0 ? 'none reported' : dollars(f.debt), f.debtEnd ? `on ${date(f.debtEnd)}, from the report before` : ''],
    f.bought && ['Spent on buying companies', dollars(f.bought), 'in the last four quarters'],
  ].filter(Boolean);
}
/** What to say about a report that came out after our monthly file was made, or ''. */
export const newerNote = n => !n ? '' : n.read ? `These figures are from its new report, filed ${date(n.filed)}.` : `A newer report came out on ${date(n.filed)}. We have not read it yet, so these figures are from the one before.`;
function companyLine({ now, info, rating }) {
  const f = info.figures, v = valueFigures(f, now), rows = figureRows(f, now), growth = v.growth ?? v.yearGrowth, T = COMPANY_TEST;
  const head = growth != null ? `Its sales are ${Math.abs(growth) < 0.005 ? 'about the same as' : `${upDown(growth)} on`} a year ago` : f.profit != null ? `It made a ${f.profit < 0 ? 'loss' : 'profit'} of ${dollars(Math.abs(f.profit))} in a year` : 'What the company itself reports';
  const cash = !f.lender && !f.debtEnd && f.cash != null && f.debt != null ? f.debt === 0 ? 'It reports no debt.' : f.cash >= f.debt ? 'It has more cash than debt.' : `It owes ${dollars(f.debt)} and has ${dollars(f.cash)} in cash.` : '';
  return {
    id: 'company', head, text: [v.pe ? `At this price you pay about ${v.pe >= 1000 ? 'over 1,000' : Math.round(v.pe)} times its yearly profit.` : v.peNone ? 'It lost money over the last four quarters.' : '', cash,
      f.bought ? 'Some of the growth may come from companies it bought.' : '', rating?.letter ? `We rate it ${rating.letter}: ${rating.title.charAt(0).toLowerCase()}${rating.title.slice(1)}${info.newer ? ', from the report before' : ''}.` : '', info.newer && !info.newer.read ? newerNote(info.newer) : ''].filter(Boolean).join(' '), tag: FACT,
    used: [...rows.map(([a, b, note]) => [a, note ? `${b}, ${note}` : b]), rating?.letter && ['Our company rating', rating.letter]].filter(Boolean),
    rule: `The figures are from its reports to the SEC up to ${date(f.end)}, ${f.end.slice(0, 4)}. ${f.debtEnd ? 'It came out after we last worked out our ratings, so we read it straight from the SEC, line for line the way we read the one before. ' : ''}We only multiply its shares by the price now. Profit includes one-off gains and losses.`,
    test: rating?.letter ? `The figures are facts. The letter was tested: of past E companies, ${Math.round(T.failedE[0])} to ${Math.round(T.failedE[1])} in 100 got into serious trouble within two years, and of A companies about 2 in 100. We have not shown that better letters lead to better share prices.` : 'Nothing to test: these are figures the company reported.',
    gap: 'What happened after its last report, and shares it made or bought back since then.', links: [info.newer && { name: `Its new report, filed ${date(info.newer.filed)}`, url: info.newer.url }, sec(info.cik)].filter(Boolean),
  };
}

/** How the price moved on an earnings report: from the last close before it to the first one after. Null until then. */
export function reaction(daily, report) {
  if (!report.when) return around(daily, report.day);
  const i = daily.findIndex(b => b.t >= report.day);
  if (i < 1) return null;
  const late = report.when === 'after' && daily[i].t === report.day;
  return { before: daily[late ? i : i - 1], after: daily[late ? i + 1 : i] ?? null };
}
function reportLine({ sym, daily, market, fund, info }) {
  // when the calendar lacks the hour, the company's own announcement at the SEC has it
  const told = info.filings?.find(f => f.words.includes(RESULTS) && partOfDay(f.at).day === info.report.day), hour = told && partOfDay(told.at).part;
  const r = { ...info.report, when: info.report.when ?? (hour === 'during' ? null : hour ?? null) }, diff = r.expected == null ? null : r.actual - r.expected, level = diff != null && Math.abs(diff) < 0.005;
  const a = reaction(daily, r), over = (rows, x) => { const p = rows?.findLast(b => b.t <= x.before.t), q = rows?.findLast(b => b.t <= x.after.t); return p && q ? q.c / p.c - 1 : null; };
  const own = a?.after ? a.after.c / a.before.c - 1 : null, spy = own == null ? null : over(market, a), grp = own == null || !fund ? null : over(fund, a);
  const earned = r.actual < 0 ? `It lost ${perShare(-r.actual)} a share` : `It earned ${perShare(r.actual)} a share`;
  return {
    id: 'report', head: diff == null ? `${earned} in its last report` : level ? `${earned}, as expected` : `${earned}, ${diff > 0 ? 'better' : 'worse'} than expected`,
    text: [`It reported on ${date(r.day)}${r.when === 'before' ? ' before the market opened' : r.when === 'after' ? ' after the market closed' : ''}.${diff == null || level ? '' : ` Analysts expected ${r.expected < 0 ? `a loss of ${perShare(-r.expected)}` : perShare(r.expected)}.`}`,
      own == null ? 'The market has not closed since then, so we can’t show how the price took it.' : `By the next close the price ${moved(own)}${spy == null ? '' : `, while the S&P 500 ${moved(spy)}`}${grp == null ? '' : ` and ${info.group.name} ${moved(grp)}`}.`].join(' '), tag: FACT,
    used: [['Profit per share', perShare(r.actual)], r.expected != null && ['What analysts expected', perShare(r.expected)], own != null && [`${sym}, ${date(a.before.t)} to ${date(a.after.t)}`, upDown(own)], spy != null && ['S&P 500, same days', upDown(spy)], grp != null && [`${cap(info.group.name)}, same days`, upDown(grp)]].filter(Boolean),
    rule: r.when ? 'We take the last close before the report and the first close after it.' : 'We don’t know the hour of this report, so we take the close of the day before and the close of the day after.', test: 'Nothing to test: these are results and prices. A better result often comes with a falling price, because the price also reacts to what the company says about the future.',
    gap: 'What the company said about the coming quarters. Yahoo’s figure usually leaves out one-off costs, so it can differ from the official one and from other sites.', links: [{ name: 'Earnings at Yahoo Finance', url: `https://finance.yahoo.com/quote/${encodeURIComponent(sym)}/analysis/` }, told && { name: 'Its announcement at the SEC', url: told.url }, info.cik && sec(info.cik)].filter(Boolean),
  };
}

const WHEN = { before: 'before the market opened', during: 'while the market was open', after: 'after the market closed' };
const cut = s => s.length > 110 ? s.slice(0, 108).replace(/\s+\S*$/, '') + '…' : s;
const what = x => x.words ? `an SEC filing about ${x.words}` : `“${cut(x.title)}”${x.publisher ? ` (${x.publisher})` : ''}`;
/** "Dec 23, 4:06 PM ET, after the market closed" */
const stamp = (x, days) => { const p = partOfDay(x.at); return `${date(p.day)}, ${clock(x.at)}${days.has(p.day) ? `, ${WHEN[p.part]}` : ''}`; };
function newsLine({ sym, live, info }) {
  const filings = info.filings ?? [], heads = (info.headlines ?? []).filter(h => !isFiller(h.title)), days = new Set(live.map(b => b.t));
  if (!info.filings && !info.headlines) return null;
  const all = [...filings, ...heads].sort((a, b) => b.at - a.at), { moves, waiting } = matchMoves(live, all);
  // What came out while the market was open may be about a move that had already begun. A filing comes from the company itself, so it goes first.
  const best = m => m.before.find(x => x.words && partOfDay(x.at).part !== 'during') ?? m.before.find(x => partOfDay(x.at).part !== 'during') ?? m.before[0], early = x => partOfDay(x.at).part !== 'during';
  const m = live.slice(-5).some(b => b.t === moves[0]?.day) ? moves[0] : null, first = m && best(m), next = waiting.find(x => x.words) ?? waiting[0], prev = m && live[live.findIndex(b => b.t === m.day) - 1];
  // the newest 50 headlines may not go back that far
  const seen = m && info.headlines && info.reach != null && partOfDay(info.reach).day <= prev.t;
  const missing = ['filings', 'headlines'].filter(k => info.failed.includes(k)).map(k => k === 'filings' ? 'its SEC filings' : 'headlines').join(' and ');
  const name = m && `its ${percent(m.move)} ${m.move < 0 ? 'fall' : 'rise'} on ${date(m.day)}`;
  const text = [!m ? '' : first ? `${cap(what(first))} came out ${stamp(first, days)}. ${early(first) ? 'It came first, but that does not make it the reason.' : 'Part of the move may have come before it.'}`
    : seen ? 'We looked from the close before it up to that day’s close.' : `${info.headlines ? 'Our headlines don’t go back that far' : 'We could not load headlines right now'}${info.filings ? ', and its SEC filings show nothing new for that day' : ''}.`,
  next ? `New since the last close: ${what(next)}, ${stamp(next, days)}. The market has not had a normal trading day to react to it.` : !m && all[0] ? `The newest is ${what(all[0])}, ${stamp(all[0], days)}.` : ''].filter(Boolean).join(' ');
  const listed = [...new Set([...waiting.slice(0, 3), ...moves.slice(0, 4).map(best).filter(Boolean), ...filings.slice(0, 3)])].sort((a, b) => b.at - a.at).slice(0, 8);
  return {
    id: 'news', head: !m ? 'No unusually big day in the last week' : !first ? seen ? `We found no news before ${name}` : `We can’t see all the news before ${name}` : early(first) ? `There was news before ${name}` : `News came out during ${name}`, text, tag: FACT,
    used: moves.slice(0, 4).map(d => { const x = best(d); return [`${date(d.day)}: ${upDown(d.move)}`, x ? `${early(x) ? 'after' : 'during it,'} ${what(x)}` : 'nothing found']; }),
    rule: 'A big day is one that beats 80% of its last 60 days. We look for filings and headlines from the close before it up to its own close. News that came out later can’t be the reason.',
    test: 'Nothing to test: these are dates and times. Most big days have no single clear reason.',
    gap: `Whether the news caused the move.${info.headlines ? ` We only see the newest headlines${info.reach ? `, back to ${date(partOfDay(info.reach).day)}` : ''}, and leave out stock tips and lists.` : ''}${info.filings || missing ? '' : ` We don’t follow ${sym}’s filings.`}${missing ? ` We could not load ${missing} right now.` : ''}`,
    links: listed.map(x => ({ name: `${cap(what(x))}, ${stamp(x, days)}`, url: x.url })),
  };
}

function changeLine({ sym, L, A, pos, bias, exact, now, plain }) {
  const S = L.side, exit = pos?.owns ? A?.exit : null, level = S && bias?.ok && !bias.protBroken ? bias.protected?.p : null, warned = A?.key === 'warn' && S >= 0, parts = [];
  const chart = { '1h': 'hour', '4h': 'four hours', '1d': 'day', '1w': 'week', '1mo': 'month' }[bias?.tf] ?? 'candle';
  if (S < 0) parts.push(level ? `A ${chart} that ends above ${exact(level)}, or a new pair of higher highs and higher lows, would end this ${plain ? 'fall' : 'warning'}.` : `A new pair of higher highs and higher lows would end this ${plain ? 'fall' : 'warning'}.`);
  else if (warned) parts.push('A new pair of higher highs and higher lows would end this warning.');
  else if (S > 0 && (exit ?? level) != null) parts.push(`A ${chart} that ends below ${exact(exit ?? level)} would break the rise this goes by${exit != null ? ', and turn this into a warning to look again' : ''}.`);
  else if (exit != null) parts.push(`A fall below ${exact(exit)}, the bottom of its recent range, would turn this into a warning to look again. Two higher highs and lows in a row would make it a rise.`);
  else parts.push(L.state === 'no-data' ? 'More past prices. We need them before we can read the chart.' : S > 0 ? 'Two lower highs and lows in a row would turn the rise into a fall.' : 'Two higher highs and lows in a row would make it a rise, and two lower ones a fall.');
  const at = exit ?? level;
  return {
    id: 'change', head: 'What would change this answer', text: parts.join(' '), tag: RULE, used: [['Price now', exact(now)], at != null && !warned && [S < 0 ? 'The high to beat' : 'The price to watch', `${exact(at)}, ${upDown(at / now - 1)} from now`]].filter(Boolean),
    rule: 'The answer goes by the same highs and lows as the first line. We read them again each time a new candle closes. It also changes with the time you plan to hold.',
    test: 'This is where our rule changes its mind. It does not say what happens next.', gap: 'When it will happen, if it does.', links: [yahoo(sym)],
  };
}

/**
 * All lines that can be said now, in order.
 * @param {any} x see meansRead in chart-engine.js
 * @returns {{ sum: string, lines: Line[] }}
 */
export function readMeans(x) {
  const { pos, info } = x, lines = [trendLine(x)];
  if (x.drop && x.sym !== 'SPY') lines.push(fallLine(x));
  if (x.ride) lines.push(rangeLine(x));
  if (pos?.owns) lines.push(stakeLine(x));
  if (info?.figures && figureRows(info.figures, x.now).length > 1) lines.push(companyLine(x));
  if (info?.report) lines.push(reportLine(x));
  const news = info && !x.fundItself && newsLine(x);
  if (news) lines.push(news);
  lines.push(changeLine(x));
  const c = x.sym === 'SPY' ? null : x.drop, g = c?.group, part = pos?.owns && x.weight ? `${x.sym} is ${x.weight.share < 0.01 ? 'under 1%' : `${Math.round(x.weight.share * 100)}%`} of your stocks${x.heavy ? ', which is a lot in one company, so put new money elsewhere' : ''}.` : '';
  const cause = !c || c.kind === 'small' ? '' : c.kind === 'market' ? `The whole market fell with ${x.sym}.` : c.kind === 'group' || c.kind === 'partgroup' ? `${cap(shareInWords(g.share))} of its fall since ${date(c.since)} matches ${g.name}.` : '';
  return { sum: [cause, part].filter(Boolean).join(' '), lines };
}
