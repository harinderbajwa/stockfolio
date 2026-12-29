// Which news about a company is worth keeping, and which days belong to one story. Yahoo lists 50 headlines
// at a time, most of them repeats, opinions and lists. Here repeats become one event, each event gets a weight
// from what it is about and how many outlets had it, and a day keeps its heaviest ones: up to eight on a day
// with an unusually big move, five on any other. The same rule for every stock and every member, without AI.
// A weight says what is worth reading first, never that it moved the price. Pure functions, no I/O.
import { feltOn, isFiller } from './timing.js';
import { size } from './size.js';

/** What news can be about: id, plain words, weight, how a headline shows it. The first that fits counts. */
const TOPICS = [
  ['drug', 'a drug trial or approval', 5, /\b(fda|pivotal|phase (2|3|ii|iii)\b|clinical trial|topline|drug approval|priority review)/i],
  ['recall', 'a recall or safety probe', 5, /\b(recall(s|ed|ing)?|nhtsa|safety (probe|investigation|defect)|grounded|(door|safety|crash|defect)\b.*\b(probe|investigation))\b/i],
  ['deal', 'a takeover or sale', 5, /\b(acqui(res?|red|ring|sition)|merger?|merges|takeover|buyout|unsolicited|superior offer|spin-?off|(agrees?|agreed|plans?|offers?) to (buy|sell)|closes .*deal|finali[sz]es sale|explor\w+ (a )?(potential )?sale)\b/i],
  ['results', 'earnings or its outlook', 5, /\b(q[1-4]\b.*\b(results?|earnings|profit|revenue|sales)|(quarter\w*|full-year|annual) (results|earnings|profit|revenue|loss)|earnings (beat|miss|call|report|top|fall|rise)|(raises|cuts|lowers|lifts|withdraws|reaffirms|trims).*\b(forecast|guidance|outlook)|profit warning)\b/i],
  ['breach', 'a cyberattack or outage', 4, /\b(cyberattack|hack(ed|ers)?|data breach|ransomware|outage)\b/i],
  ['court', 'a court case or fine', 4, /\b(lawsuits?|sues?|sued|judge|court|jury|verdict|settle(s|d|ment)?|patent dispute|antitrust|fined|\$[\d.]+[mb]?\w* fine|sec (charges|probe)|subpoena|investigat(es|ion|ing)|probe)\b/i],
  ['rules', 'government rules or tariffs', 4, /\b(tariffs?|export (controls?|curbs?|ban|rules|licen[cs]e)|blacklist|sanctions?|ban on|bans|chip curbs)\b/i],
  ['people', 'a change at the top', 4, /\b((ceo|cfo|coo|chief \w+( officer)?|chair(man|woman)?)\b.*\b(steps? down|resigns?|retires?|leaves?|leaving|ousted|departs?|to replace|successor|named|appointed)|(names|appoints|hires)\b.*\b(ceo|cfo|coo|chief|chair\w*|president))\b/i],
  ['jobs', 'job cuts', 4, /\b(layoffs?|lays? off|job cuts|cut(s|ting)? .*jobs|headcount|workforce (cuts|reduction))\b/i],
  ['money', 'new shares, buybacks or its dividend', 3, /\b(buyback|share repurchase|repurchase program|(raises|raised|cuts|suspends|declares|hikes).*dividend|(public|stock|share|notes?|convertible).*\boffering|stock split)\b/i],
  ['rating', 'analysts changing their view', 3, /\b(downgrad(es?|ed)|upgraded|upgrades? .*\bto (buy|overweight|outperform|hold|neutral)|price targets?|initiates? coverage|(raises?|cuts?|hiked?) .*\btargets?)\b/i],
  ['order', 'an order or contract', 3, /\b(contract|orders? (for|from)|receives order|wins .*(deal|order|contract)|(multi-year|supply|major) (agreement|deal)|team(s|ed)? up|partner(s|ed|ship)?|collaborat\w+)\b/i],
  ['product', 'a new product', 2, /\b(launch(es|ed)?|unveils?|introduces|begins shipping|starts .*shipments|rolls out)\b/i],
  ['insider', 'managers selling or giving away shares', 2, /\b(insider sold|sold .*of (his|her|their) (stock|stake|shares)|gift(s|ed)? .*shares)\b/i],
];
export const TOPIC_IDS = TOPICS.map(t => t[0]);
/** @param {string} title @returns {{ id: string, words: string, weight: number } | null} */
export function topicOf(title) {
  const t = TOPICS.find(([, , , re]) => re.test(title));
  return t ? { id: t[0], words: t[1], weight: t[2] } : null;
}
export const topicWords = id => TOPICS.find(t => t[0] === id)?.[1] ?? null;

/** Outlets that mostly comment on stocks. Theirs is rarely the news itself, so alone they count for less. */
export const COMMENT = /motley fool|tikr|24\/7|trefis|simply wall|insider monkey|barchart|zacks|schaeffer|tipranks|stocktwits|gurufocus|beincrypto|marketbeat|seeking alpha|investorplace|benzinga pred/i;
/** Opinions, forecasts of a market's size, and looking back at the price. */
const OPINION = /^[‘“"']|\b(opinion|warns? you|portfolio|retirees?|bulls?|bears?|upside|gains (from here|moving|emerge)|cramer|buffett|cathie wood|burry|(worst|best|worst-ever) (year|stock|december|quarter)|market (size|forecast|to reach)|forecast to grow|strategic research|predicts|52-week|shares? in focus|stock in focus|sector update|year-to-date|earnings release date|announces date|technical outlook|conference call|earnings investor call|what to expect|stock price|owners should|soars|skyrockets|moonshot|valuation|record (low|high)|holders?|investors may)\b|\byou\b|\b(stock|shares) (is|are|could|may|can|has|looks?|at)\b/i;

const STOP = new Set('about after again against also amid among another back been before being below between both could days does down during each every first from have here into just know last late like made make makes many more most much near need news next only other over says said some still such take than that their them then there these they this time under until week weeks were what when where which while will with within would year years today stock stocks share shares market markets investors wall street billion million company companies inc corp group report reports reported reportedly announces announced update plans first new former formerly'.split(' '));
/** Words that many headlines on the same subject share, so they do not show that two are about the same event. */
const USUAL = 'adjusts adjusted raises lowers cuts price target rating neutral overweight outperform keeps maintains initiates coverage analyst names named appoints chief officer president executive hires acquire acquires acquired acquisition deal agreement trial pivotal phase approval approves therapeutics results earnings quarter second third fourth fiscal call forecast guidance outlook partner partners collaboration strategic contract order orders launches data center centers'.split(' ');
const stem = w => w.replace(/(ing|ies|es|ed|s)$/, '');
const usual = new Set(USUAL.map(stem));
const FORMS = new Set('inc corp corporation company co ltd limited plc holdings holding group trust international global american national united first general energy financial'.split(' '));
/** Whether a headline names the company itself. Without its name we can't tell, and count it as if it did. */
function named(title, name) {
  const words = name.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2 && !FORMS.has(w)), t = title.toLowerCase();
  return !words.length || (words.some(w => t.includes(w)) && !/\bformer(ly)?\b|\bvet(eran)?\b/.test(t));
}
/** The words that say what a headline is about, without the company's own name. */
export function subject(title, name = '') {
  const own = new Set(name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(stem));
  return new Set(title.toLowerCase().replace(/[’']s\b/g, '').split(/[^a-z0-9]+/).filter(w => (w.length > 3 || /^\d{3}$/.test(w)) && !STOP.has(w)).map(stem).filter(w => !own.has(w) && !usual.has(w)));
}
const common = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n; };
/** Several analysts on one day, or several looks at one earnings report, are one event. */
const ONE_A_DAY = ['rating', 'results'];
/** The same event told by another outlet. */
const same = (a, b) => { if (a.topic === b.topic && ONE_A_DAY.includes(a.topic)) return true; const n = common(a.about, b.about), of = Math.min(a.about.size, b.about.size); return n >= 3 || (n >= 2 && (n / of >= 0.4 || (a.topic && a.topic === b.topic))); };
/** A later step of the same story. Stricter than `same`: words such as a product's name come back in unrelated news. */
const goesOn = (a, b) => { if (a.topic === 'rating') return false; const n = common(a.about, b.about); return n >= 3 || (n >= 2 && !!a.topic && a.topic === b.topic); };

/**
 * @typedef {{ title: string, publisher: string, url: string, at: number }} Item seconds since 1970
 * @typedef {Item & { topic: string | null, outlets: string[], story: number, weight: number }} Event
 *   story: when the first event of the same story came out, so events with the same number belong together
 */
/** How much an event says: what it is about, how many outlets had it, and whether any of them reports news. */
function weigh(e, goes, name) {
  const base = TOPICS.find(t => t[0] === e.topic)?.[2] ?? 1, spread = 1 + 0.5 * (Math.min(e.outlets.length, 5) - 1);
  return Math.round(base * spread * (e.outlets.every(o => COMMENT.test(o)) ? 0.4 : 1) * (named(e.title, name) ? 1 : 0.5) * (goes ? 1.3 : 1) * 10) / 10;
}
/** Days looked at again on each run, and days between two events of one story. */
export const LOOK_BACK = 10;
/** What came out since the last close is kept from a lower weight, as other outlets may still follow. The page shows it from this one. */
export const SHOWN = 2;
/** At most this many a day, and the least they must weigh: on a day still going on, on a day with a big move, and on any other. */
const KEEP = { open: [8, 1], big: [8, 2], usual: [5, 2] };

/**
 * What to keep, from what was kept before and what is new. Run again with the same news it gives the same answer.
 * @param {Partial<Event>[]} kept
 * @param {Item[]} fresh
 * @param {{ t: string, c: number }[]} daily closed days, oldest first
 * @param {string} name the company's
 * @returns {Event[]} oldest first
 */
export function remember(kept, fresh, daily, name) {
  const days = daily.map(b => b.t), from = days[Math.max(0, days.length - LOOK_BACK)], moves = daily.map((b, i) => i ? b.c / daily[i - 1].c - 1 : 0);
  const known = new Set(kept.map(k => k.url));
  const items = [...kept, ...fresh.filter(h => !known.has(h.url) && (feltOn(days, h.at) ?? '9') >= from && !isFiller(h.title) && !OPINION.test(h.title))]
    .map(h => ({ title: h.title, publisher: h.publisher, url: h.url, at: h.at, topic: h.topic ?? topicOf(h.title)?.id ?? null, outlets: h.outlets ?? [h.publisher], story: h.story ?? 0, weight: h.weight ?? 0, about: subject(h.title, name), day: feltOn(days, h.at) }))
    .sort((a, b) => a.at - b.at);
  const old = items.filter(e => e.day && e.day < from), byDay = new Map();
  for (const e of items) if (!e.day || e.day >= from) {
    const list = byDay.get(e.day) ?? []; byDay.set(e.day, list);
    const twin = list.find(x => x.all.some(y => same(y, e)));
    if (!twin) { list.push({ ...e, all: [e] }); continue; }
    twin.all.push(e); twin.outlets = [...new Set([...twin.outlets, ...e.outlets])];
    // the first outlet that reports news gives the headline
    if (COMMENT.test(twin.publisher) && !COMMENT.test(e.publisher)) Object.assign(twin, { title: e.title, publisher: e.publisher, url: e.url, at: e.at, topic: e.topic ?? twin.topic, about: e.about });
    else twin.topic ??= e.topic;
    twin.story ||= e.story;
  }
  const out = [...old];
  // days in order, those still going on last
  for (const [day, list] of [...byDay].sort(([a], [b]) => (a ?? '9') < (b ?? '9') ? -1 : 1)) {
    for (const e of list) {
      const before = e.story ? null : out.findLast(p => goesOn(p, e) && near(days, p.day, day));
      e.story ||= before?.story || e.at;
      e.weight = weigh(e, e.story !== e.at, name);
    }
    const i = day ? days.indexOf(day) : -1, s = i > 0 ? size(moves.slice(1, i + 1)) : null, [most, least] = KEEP[!day ? 'open' : !s || s.share >= 0.8 ? 'big' : 'usual'];
    out.push(...list.filter(e => e.weight >= least).sort((a, b) => b.weight - a.weight || a.at - b.at).slice(0, most).sort((a, b) => a.at - b.at));
  }
  return out.map(e => ({ title: e.title, publisher: e.publisher, url: e.url, at: e.at, topic: e.topic, outlets: e.outlets.slice(0, 8), story: e.story, weight: e.weight }));
}
const near = (days, a, b) => { const i = a ? days.indexOf(a) : days.length, j = b ? days.indexOf(b) : days.length; return j - i <= LOOK_BACK; };
