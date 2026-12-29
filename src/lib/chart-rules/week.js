// "This week" on Charts: each of the last five trading days of one stock, split into the part that went with the
// whole market, the part that went with its industry and the part that was its own, beside what came out that day
// and the days before that belong to the same story. The parts are arithmetic from how closely the prices moved
// together in the year before. They say what a move went with, never what caused it. The same for every member.
// Pure functions, no I/O.
import { reasonsOf } from './reasons.js';
import { KINDS, sideByWords, sizeOf, weightOf } from './sides.js';
import { size } from './size.js';
import { COMMENT, SHOWN, topicWords } from './stories.js';
import { feltOn, partOfDay } from './timing.js';

const YEAR = 252, ENOUGH = 120;
/** How closely what is left of the stock and of its fund must have moved together for the industry to get a part. */
const LINKED = 0.25;
export const DAYS = 5;
/** Its story goes on for this many trading days after an earnings report. */
const AFTER_REPORT = 10;
/** News that weighs this much (stories.js) is still shown on this many trading days after it, also when nothing new came out. */
const HEAVY = 5, AFTER_NEWS = 3;

const tenth = v => Math.round(v * 1000) / 1000;
/** "4.2%", without a sign */
export const points = v => `${(Math.abs(v) * 100).toFixed(1)}%`;
export const way = v => tenth(v) === 0 ? 'Level' : `${v < 0 ? 'Down' : 'Up'} ${points(v)}`;
const date = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** @param {number[]} a @param {number[]} b */
function together(a, b) {
  const n = a.length, ma = a.reduce((t, x) => t + x, 0) / n, mb = b.reduce((t, x) => t + x, 0) / n;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
  return { beta: bb ? ab / bb : 0, corr: aa && bb ? ab / Math.sqrt(aa * bb) : 0 };
}

/**
 * How the stock moved from one close to a later one, in parts that add up to the move as shown (to 0.1%).
 * @param {{ t: string, c: number }[]} stock daily candles, oldest first. The last may be today's
 * @param {{ t: string, c: number }[] | null} market
 * @param {{ t: string, c: number }[] | null} fund its industry's, or null
 * @param {string} from the close it starts at
 * @param {string} to
 * @returns {{ move: number, market: number, group: number | null, own: number } | null} null without prices for both days or with too short a past
 */
export function partsOf(stock, market, fund, from, to) {
  const M = new Map(market?.map(b => [b.t, b.c])), F = fund && new Map(fund.map(b => [b.t, b.c])), S = new Map(stock.map(b => [b.t, b.c]));
  const over = m => m.has(from) && m.has(to) ? m.get(to) / m.get(from) - 1 : null, all = over(S), mkt = over(M);
  if (all == null || mkt == null) return null;
  const end = stock.findIndex(b => b.t === from), s = [], m = [], f = [], sf = [], mf = [];
  for (let i = Math.max(1, end - YEAR + 1); i <= end; i++) {
    const a = stock[i - 1].t, b = stock[i].t;
    if (!M.has(a) || !M.has(b)) continue;
    const x = stock[i].c / stock[i - 1].c - 1, y = M.get(b) / M.get(a) - 1;
    s.push(x); m.push(y);
    if (F?.has(a) && F.has(b)) { f.push(F.get(b) / F.get(a) - 1); sf.push(x); mf.push(y); }
  }
  if (s.length < ENOUGH) return null;
  const beta = together(s, m).beta, move = tenth(all), part = tenth(beta * mkt);
  let group = null;
  const g = F && over(F);
  if (g != null && f.length >= ENOUGH) {
    // only what the fund did beyond the market, so that nothing counts twice
    const bf = together(f, mf).beta, { beta: b, corr } = together(sf.map((x, i) => x - beta * mf[i]), f.map((x, i) => x - bf * mf[i]));
    if (corr >= LINKED) group = tenth(b * (g - bf * mkt));
  }
  return { move, market: part, group, own: tenth(move - part - (group ?? 0)) };
}

/**
 * Each part as a percentage of the move, adding up to 100. Null when the parts pull both ways: then none is a share of the whole.
 * @param {number[]} parts
 * @param {number} move
 * @returns {number[] | null}
 */
export function sharesOf(parts, move) {
  if (!move || parts.some(v => v * move < 0)) return null;
  const raw = parts.map(v => v / move * 100), out = raw.map(Math.floor), left = Math.round(100 - out.reduce((t, x) => t + x, 0));
  raw.map((v, i) => [v - out[i], i]).sort((a, b) => b[0] - a[0]).slice(0, left).forEach(([, i]) => { out[i]++; });
  return out;
}

/**
 * Something known before the day: its dividend, or the day most options end.
 * @param {string} day
 * @param {{ day: string, amount: number }[] | undefined} paid
 * @param {{ t: string, c: number }} before the last close before it
 */
export function knownDate(day, paid, before) {
  const d = paid?.find(x => x.day > before.t && x.day <= day), at = new Date(day + 'T12:00:00Z');
  if (d) return `Dividend day: a buyer no longer gets the $${d.amount.toFixed(d.amount < 0.1 ? 3 : 2)} a share. Prices usually start lower by about that, here ${points(d.amount / before.c)}.`;
  if (at.getUTCDay() !== 5 || at.getUTCDate() < 15 || at.getUTCDate() > 21) return null;
  return at.getUTCMonth() % 3 === 2 ? 'Known date: the quarter’s options and index changes. Trading is often heavy.' : 'Known date: the month’s options end. Trading is often heavy.';
}

/** Outlets that comment come after those that report. */
const comments = n => COMMENT.test(n.publisher) ? 1 : 0;
/** "An hour later: down 6.4%. Chip stocks: down 0.3%." @param {{ move: number, beside: number, industry: boolean }} h @param {string | null} group */
const hourWords = (h, group) => `An hour later: ${way(h.move).toLowerCase()}. ${h.industry && group ? group.charAt(0).toUpperCase() + group.slice(1) : 'S&P 500'}: ${way(h.beside).toLowerCase()}.`;

/** What a move mostly went with, in a few words. `usual`: no bigger than on most days. */
export function wentWith(p, groupName, usual) {
  if (!p.move) return '';
  const same = [['the whole market', p.market], [groupName, p.group ?? 0], [null, p.own]].filter(([, v]) => v * p.move > 0).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const total = same.reduce((t, [, v]) => t + Math.abs(v), 0), [[first, v], second] = same, say = n => n ? `with ${n}` : 'on its own';
  const words = Math.abs(v) / total >= 0.6 ? `Moved mostly ${say(first)}` : `Moved partly ${say(first)}, partly ${say(second[0])}`;
  return usual ? `A normal day. ${words}` : words;
}

/**
 * @typedef {{ words: string | null, title: string, publisher: string, url: string, at: number, story: number, filing: boolean, weight: number, hour: string | null }} News hour: how the price stood an hour after it
 * @typedef {import('./reasons.js').Reason} Reason
 * @typedef {{ id: 'market' | 'group' | 'own', name: string, v: number, share: number | null, reasons: Reason[] }} Part share: percent of the move
 * @typedef {{ title: string, publisher: string, url: string, at: number, hour?: string | null }} Link
 * @typedef {{ id: string, kind: string, label: string, side: 'good' | 'bad' | 'unclear', size: number, outlets: number, note: string, news: Link[] }} Item one piece of news as the page draws it. size: 1 to 3, how much it weighs. news: what the page links to, first the one to read
 * @typedef {{ market: Item[], group: Item[], own: Item[] }} Items
 * @typedef {{ day: string, items: Items, rows: Part[], known: string | null, unknown: boolean, live: boolean, move: number, parts: ReturnType<typeof partsOf>, usual: boolean, says: string, news: News[], econ: string[], more: { text: string, news: News[] } | null }} Day
 * @typedef {{ days: Day[], since: Item[], sees: string | null, group: string | null }} Week
 */
/**
 * @param {any} x see `known` in chart-engine.js: live, marketLive, fundLive, info
 * @returns {Week | null}
 *   since: came out after the last close. sees: from which day on we have its headlines
 */
export function readWeek({ live, daily, marketLive, fundLive, info }) {
  if (!info || !live || live.length < 3) return null;
  const days = live.map(b => b.t), group = info.group?.name ?? null, moves = live.map((b, i) => i ? b.c / live[i - 1].c - 1 : 0);
  const news = [
    ...(info.filings ?? []).filter(f => !f.routine).map(f => ({ words: null, title: `SEC filing: ${f.words}`, publisher: 'SEC', url: f.url, at: f.at, story: f.at, filing: true, weight: 0, hour: info.hours?.[f.url] ? hourWords(info.hours[f.url], group) : null })),
    ...(info.events ?? []).filter(e => e.weight >= SHOWN).sort((a, b) => b.weight - a.weight).map(e => ({ words: topicWords(e.topic), title: e.title, publisher: e.publisher, url: e.url, at: e.at, story: e.story, filing: false, weight: e.weight, hour: null })),
  ].map(n => ({ ...n, day: feltOn(days, n.at) }));
  // the day whose close was the first after its last earnings report
  const r = info.report, told = r && info.filings?.find(f => f.results && partOfDay(f.at).day === r.day), late = r && (r.when ?? (told ? partOfDay(told.at).part : null)) === 'after';
  const reported = r ? days.find(d => late ? d > r.day : d >= r.day) : null;
  const read = i => {
    const day = days[i], parts = partsOf(live, marketLive, fundLive, days[i - 1], day), s = size(moves.slice(1, i + 1)), own = news.filter(n => n.day === day), big = parts && Math.abs(parts.market) >= 0.005;
    const usual = !!s && s.share < 0.5, rows = parts ? rowsOf(parts, i) : [], items = { ...aroundOf(rows, i), own: ownOf(day) }, more = earlier(i, own), mine = rows.at(-1);
    // a good part was its own, and nothing was found that goes with it, though we have the headlines of that day
    const unknown = !!mine && !!info.seen && partOfDay(info.seen).day <= day && !usual && !items.own.some(x => x.side !== (moves[i] > 0 ? 'bad' : 'good')) && !more && mine.v * moves[i] > 0 && Math.abs(mine.v) >= 0.2 * Math.abs(moves[i]);
    return { day, items, rows, known: knownDate(day, info.paid, live[i - 1]), unknown, live: i === live.length - 1 && live.length > daily.length, move: tenth(moves[i]), parts, usual, says: parts ? wentWith(parts, group, usual) : '', news: own, econ: big ? (info.econ ?? []).find(e => e.day === day)?.names.slice(0, 2) ?? [] : [], more };
  };
  /** The company's own news of a day, or with null what came out since the last close. As the AI judged it, or by the words of the headlines for days it has not seen. */
  const ownOf = day => {
    const on = at => feltOn(days, at) === day && (day !== null || partOfDay(at).day >= days.at(-1)), seen = info.judged && (day === null || partOfDay(info.judged.since).day < day);
    const items = seen ? info.judged.events.flatMap((e, k) => {
      const news = e.news.filter(n => on(n.at)), outlets = new Set(news.map(n => n.publisher)).size;
      return news.length ? [{ id: `own-${k}`, kind: e.kind, label: e.label, side: e.side, size: sizeOf(weightOf(e.kind, outlets)), outlets, note: '', news: [...news].sort((a, b) => comments(a) - comments(b) || a.at - b.at) }] : [];
    }) : (info.events ?? []).filter(e => e.weight >= SHOWN && on(e.at)).map(e => ({ id: e.url, kind: e.topic ?? 'other', label: (KINDS[e.topic] ?? KINDS.other)[0], side: sideByWords(e.title, e.topic), size: sizeOf(e.weight), outlets: e.outlets?.length ?? 1, note: '', news: [e] }));
    for (const f of (info.filings ?? []).filter(f => !f.routine && on(f.at))) {
      const link = { title: `SEC filing: ${f.words}`, publisher: 'SEC', url: f.url, at: f.at, hour: info.hours?.[f.url] ? hourWords(info.hours[f.url], group) : null }, told = f.results && items.find(x => x.kind === 'results');
      if (told) { told.news = [told.news[0], link, ...told.news.slice(1)]; continue; } // the headline says more than the name of the filing
      // earnings against what analysts expected; other filings say nothing of good or bad by themselves
      const beat = f.results && r && Math.abs(Date.parse(r.day) / 1000 - f.at) < 3 * 86_400 && r.actual != null && r.expected != null ? r.actual - r.expected : 0;
      items.push({ id: f.url, kind: f.results ? 'results' : f.boss ? 'people' : 'filing', label: KINDS[f.results ? 'results' : f.boss ? 'people' : 'filing'][0], side: beat > 0 ? 'good' : beat < 0 ? 'bad' : 'unclear', size: f.results ? 3 : 1, outlets: 1, note: '', news: [link] });
    }
    return items.sort((a, b) => b.size - a.size || b.outlets - a.outlets);
  };
  /** News about the market and the industry. Which way it went is in the headlines themselves: "stocks fall as ...". */
  const aroundOf = (rows, i) => Object.fromEntries(['market', 'group'].map(id => {
    const row = rows.find(x => x.id === id), reasons = row?.reasons ?? [], shown = new Map();
    // each picture stands beside a headline of its own: the reason with the fewest picks first, and one left without any is left out
    for (const x of [...reasons].sort((a, b) => a.news.length - b.news.length)) { const n = x.news.find(y => ![...shown.values()].some(z => z.url === y.url)); if (n) shown.set(x, n); }
    return [id, reasons.flatMap(x => {
      const first = shown.get(x);
      if (!first) return [];
      const outlets = new Set(x.news.map(n => n.publisher)).size, on = i === live.length - 1 && live.length > daily.length ? 'today' : 'that day';
      return [{ id: `${id}-${x.words}`, kind: x.words, label: x.words.charAt(0).toUpperCase() + x.words.slice(1), side: row.v > 0 ? 'good' : 'bad', size: x.today ? Math.min(outlets, 3) : 1, outlets, note: x.since ? `In the news since ${date(x.since)}${x.today ? '' : `, nothing new ${on}`}` : '', news: [first, ...x.news.filter(n => n !== first)] }];
    })];
  }));
  /** The parts of one day, with what was in the news about each. News about the market or the industry stands there only when that part counts and went the way the news says. */
  const rowsOf = (p, i) => {
    const list = [{ id: 'market', name: 'Whole market', v: p.market }, ...(p.group === null || !group ? [] : [{ id: 'group', name: group.charAt(0).toUpperCase() + group.slice(1), v: p.group }]), { id: 'own', name: 'Its own', v: p.own }];
    const shares = sharesOf(list.map(x => x.v), p.move), told = new Set();
    return list.map((x, k) => {
      const bars = x.id === 'market' ? marketLive : x.id === 'group' ? fundLive : null, on = bars ? bars.findIndex(b => b.t === days[i]) : -1, went = on > 0 ? bars[on].c / bars[on - 1].c - 1 : 0;
      const counts = went * x.v > 0 && Math.abs(x.v) >= 0.003 && Math.abs(x.v) >= 0.1 * Math.abs(p.move);
      const reasons = counts ? reasonsOf(info.around?.[x.id] ?? [], bars.map(b => b.t), on, went, x.id === 'market' ? 'SPY' : info.group.fund).filter(r => !told.has(r.words)) : [];
      reasons.forEach(r => told.add(r.words));
      return { ...x, share: shares?.[k] ?? null, reasons };
    });
  };
  /** The days before this one that belong to its story, and the move since. */
  const earlier = (i, own) => {
    const past = news.filter(n => !n.filing && n.day && n.day < days[i] && own.some(o => !o.filing && o.story === n.story)).sort((a, b) => a.at - b.at);
    const at = reported ? days.indexOf(reported) : -1, after = at > 0 && i > at && i - at < AFTER_REPORT;
    const heavy = past.length || after ? null : news.filter(n => n.weight >= HEAVY && n.day && n.day < days[i] && i - days.indexOf(n.day) <= AFTER_NEWS).sort((a, b) => b.at - a.at)[0];
    const start = past.length ? days.indexOf(past[0].day) : after ? at : heavy ? days.indexOf(heavy.day) : -1;
    if (start < 1) return null;
    const p = partsOf(live, marketLive, fundLive, days[start - 1], days[i]), move = tenth(live[i].c / live[start - 1].c - 1);
    const text = past.length ? `This story began on ${date(days[start])}. ${way(move)} since`  : heavy ? `${i - start === 1 ? 'The day' : `${i - start} trading days`} after this news. ${way(move)} since` : `Day ${i - at + 1} after its earnings report of ${date(r.day)}. ${way(move)} since`;
    return { text: `${text}${p ? `. Its own part: ${way(p.own).toLowerCase()}` : ''}.`, news: past.length ? past : heavy ? [heavy] : news.filter(n => n.filing && n.day === reported) };
  };
  const first = Math.max(1, live.length - DAYS);
  return { days: live.slice(first).map((_, k) => read(first + k)), since: ownOf(null), sees: info.seen ? partOfDay(info.seen).day : null, group };
}

/** The line on top of the page: how much of the last move came with what, and what was in the news about each part. @param {Week | null} week */
export function lineOf(week) {
  const d = week?.days.at(-1);
  if (!d?.says) return '';
  // the heaviest news of its own that does not speak against the way it went
  const about = d.items.own.find(x => x.side !== (d.move > 0 ? 'bad' : 'good'))?.label;
  if (d.usual) return 'A normal day for it';
  const why = r => r.id === 'own' ? about : r.reasons[0]?.words, name = { own: 'its own', market: 'the whole market', group: week.group };
  if (d.rows.every(r => r.share !== null)) return d.rows.filter(r => r.share >= 15).sort((a, b) => b.share - a.share).map(r => `${r.share}% ${name[r.id]}${why(r) ? ` (${why(r)})` : ''}`).join(', ');
  // the parts pull both ways: only the one that pulled most
  const top = why([...d.rows].sort((a, b) => (b.v - a.v) * Math.sign(d.move))[0]);
  return `${d.says}${top ? `. In the news: ${top}` : ''}`;
}
