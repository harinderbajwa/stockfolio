// The top of the stock page in the version where members write their own plans: the gist in a few
// short lines, each with a small picture, and six points behind it, each with a tile of a few words.
// Everyone who picks the same time frame reads the same words. It says what happened and how far the price may move, never what to do.
// Pure functions, no I/O.
import { priceAndCompany } from './conflict.js';
import { factVerdict } from './facts.js';
import { inRange } from './outlook.js';
import { figureRows, readMeans, valueFigures } from './means.js';

/** @typedef {'good' | 'look' | 'unknown'} State */
/** @typedef {{ id: string, label: string, tile: string, state: State, head: string, text: string, used: [string, string][], rule: string, test: string }} Point */
/** One line of the gist. `pic` names its picture (plans/gist.tsx), and `a` and `b` are the numbers it draws.
 * @typedef {{ pic: 'falls' | 'high' | 'growth' | 'ways' | 'ride' | 'none', text: string, a: number, b: number }} Row */
/** @returns {Row} */
const row = (pic, text, { a = 0, b = 0 } = {}) => ({ pic, text, a, b });

const percent = v => `${(Math.abs(v) * 100).toFixed(Math.abs(v) < 0.0995 ? 1 : 0)}%`;

/** "Credo Technology Group Holding Ltd" -> "Credo Technology": the name as people say it. */
export function shortName(name, sym) {
  const s = String(name || '').replace(/^The\s+/i, '').replace(/\s*[,(].*$/, '')
    .replace(/\s+(Common Stock|Ordinary Shares|Class [A-C]\b.*|American Depositary.*)$/i, '')
    .replace(/(\s+(Inc|Incorporated|Corp|Corporation|Company|Co|Ltd|Limited|PLC|N\.?V|S\.?A|SE|AG|Group|Holdings?|L\.?P|& Co)\.?)+$/i, '').trim();
  return s && s.length <= 28 ? s : sym;
}

/** How the fall since its high compares with the market, for its tile. */
function against(c) {
  if (c.kind === 'small') return ['Close to its high', 'good'];
  if (c.kind === 'market') return ['Fell with it', 'look'];
  if (c.kind === 'group' || c.kind === 'partgroup') return ['Fell with its industry', 'look'];
  if (c.kind === 'partly') return ['Fell more', 'look'];
  return c.stock - c.market < -0.2 ? ['Fell far more', 'look'] : ['Fell more', 'look'];
}

const NOTHING = { used: [], rule: '' };
/** @returns {Point} */
const gap = (id, label, tile, head, text, test = 'There is nothing to test yet.') => ({ id, label, tile, state: 'unknown', head, text, test, ...NOTHING });

/**
 * @param {any} x what readMeans takes, with `name`, and `loading` while news and figures are on their way
 * @returns {{ gist: { side: number, word: string, when: string }, rows: Row[], points: Point[] }}
 */
export function readPoints(x) {
  const { L, info, drop, ride, rating, sym } = x, fund = x.fundItself;
  const lines = Object.fromEntries(readMeans({ ...x, pos: null, weight: null, heavy: false }).lines.map(l => [l.id, l]));
  const from = (id, label, tile, state) => { const { head, text, used, rule, test } = lines[id]; return { id, label, tile, state, head, text, used, rule, test }; };
  const wait = (id, label) => gap(id, label, 'Checking…', 'We are looking this up', 'It takes a few seconds.', '');
  const S = L.side, none = L.state === 'no-data';

  if (x.basic) return basic(x);

  const points = [from('trend', 'Direction', none ? 'Too new to read' : S > 0 ? 'Rising' : S < 0 ? 'Falling' : 'No clear direction', none || !S ? 'unknown' : S > 0 ? 'good' : 'look')];
  const [fell, fellState] = drop ? against(drop) : [];
  if (lines.fall) points.push(from('fall', 'Against the market', fell, fellState));
  else if (sym === 'SPY') points.push(gap('fall', 'Against the market', 'It is the market', 'This fund is the market', 'We compare the other stocks with it.', ''));
  const o = x.outlook, ahead = o?.name ?? 'Next three months', span = o ?? ride, say = inRange(o, x.about); // rebuilt decisions have no time frame here: three months
  if (lines.range && span?.low != null) points.push(from('range', ahead, `${say(span.low)} to ${say(span.high)}`, ride.step <= 1 ? 'good' : 'look'));
  else points.push(gap('range', ahead, 'No range yet', 'We can’t give a likely range yet', o?.why || 'Our range needs a full year of prices.'));

  const f = info?.figures, v = f ? valueFigures(f, x.now) : null, growth = v ? v.growth ?? v.yearGrowth : null, weak = ['D', 'E'].includes(rating?.letter);
  if (!fund) {
    if (lines.company) {
      const sales = growth == null ? f.profit != null ? f.profit < 0 ? 'Makes a loss' : 'Makes a profit' : 'Some figures' : growth > 0.02 ? 'Growing' : growth < -0.02 ? 'Shrinking' : 'Sales are flat';
      const also = weak ? `, rated ${rating.letter}` : growth != null && f.profit != null && f.profit < 0 ? ', at a loss' : !f.lender && f.debt === 0 ? ', no debt' : '';
      points.push(from('company', 'The company', sales + also, weak || (f.profit != null && f.profit < 0) || (growth != null && growth < -0.02) ? 'look' : growth == null ? 'unknown' : 'good'));
    } else points.push(x.loading ? wait('company', 'The company') : gap('company', 'The company', 'No figures', 'We have no figures for this company', 'We read them from reports to the SEC, and do not have any for this one.'));
    if (lines.report) {
      const r = info.report, d = r.expected == null ? null : r.actual - r.expected, level = d != null && Math.abs(d) < 0.005;
      points.push(from('report', 'Last report', d == null ? 'Reported' : level ? 'As expected' : d > 0 ? 'Better than expected' : 'Worse than expected', d == null ? 'unknown' : d > 0 || level ? 'good' : 'look'));
    } else points.push(x.loading ? wait('report', 'Last report') : gap('report', 'Last report', 'None found', 'We found no report from the last four months', 'Either it has not reported, or we could not load it.'));
    if (lines.news) { const quiet = lines.news.head.startsWith('No unusually'); points.push(from('news', 'This week', quiet ? 'No big day' : 'A big day', quiet ? 'good' : 'look')); }
    else points.push(x.loading ? wait('news', 'This week') : gap('news', 'This week', 'Not loaded', 'We could not load its news', 'Reload the page to try again.', ''));
  }

  const rows = none ? [row('none', 'Too few past prices to say much yet')] : [];
  if (!none && drop && sym !== 'SPY') rows.push(fallRow(drop));
  if (fund) rows.push(row('none', 'A fund: no sales or reports of its own'));
  else if (f && growth != null) {
    const same = priceAndCompany(x);
    rows.push(row('growth', `Sales ${Math.abs(growth) < 0.005 ? 'level with' : `${growth < 0 ? 'down' : 'up'} ${percent(growth)} on`} a year ago${f.profit != null && f.profit < 0 ? ', at a loss' : !f.lender && f.debt === 0 ? ', no debt' : ''}`, { a: 1, b: 1 + growth }));
    if (same) rows.push(row('ways', same > 0 ? 'Price and company agree, not a forecast' : 'Price and company disagree, either may win', { a: S, b: S * same }));
  } else if (!x.loading && !f) rows.push(row('none', 'No company figures, so that part is unknown'));
  if (ride) rows.push(row('ride', [fund ? 'A calm fund' : 'A calm stock', 'Fairly calm', 'Bumpy: big moves are normal', 'Very bumpy: big moves are normal'][ride.step], { a: ride.step }));
  return { gist: gistOf(L), rows, points };
}

/** How far back the direction looks, in two words. PERIOD in plain.js has it in full. */
const FOR = { day: 'for days', short: 'for weeks', medium: 'for months', long: 'for years' };
/** The direction in a few words. */
const gistOf = L => L.state === 'no-data' ? { side: 0, word: 'Too new to read', when: '' }
  : { side: L.side, word: L.side > 0 ? 'Rising' : L.side < 0 ? 'Falling' : 'No clear direction', when: FOR[L.role] };

/** The fall since its high beside the market's, or its industry's when that explains it. The picture shows both to scale. */
function fallRow(c) {
  if (c.kind === 'small') return row('high', c.stock > -0.0005 ? 'At its recent high' : `Close to its recent high, ${percent(c.stock)} below`, { a: c.stock });
  const g = c.kind === 'group' || c.kind === 'partgroup' ? c.group : null, other = g ? g.move : c.market;
  return row('falls', `Down ${percent(c.stock)} since its high, ${g ? g.name : 'market'} ${Math.abs(other) < 0.0005 ? 'level' : `${other > 0 ? 'up ' : g ? '' : 'down '}${percent(other)}`}`, { a: c.stock, b: other });
}

/** Crypto and imported prices: there is no company behind them, and our tests did not cover them. */
function basic({ L }) {
  const V = factVerdict(L);
  return {
    gist: gistOf(L), rows: [row('none', 'Our tests cover US stocks and funds only')],
    points: [{ id: 'trend', label: 'Direction', tile: V.title, state: V.key === 'up' ? 'good' : V.key === 'down' ? 'look' : 'unknown', head: V.title, text: V.text, used: [], rule: 'We compare its last highs and lows.', test: 'Not tested for this kind of price. In our tests on US stocks, the direction did not tell what came next.' }],
  };
}

/** What a plan can watch for this stock now, and what each stands at. Null for a figure we do not have. */
export function watchable(x) {
  const f = x.info?.figures, v = f ? valueFigures(f, x.now) : null, company = !x.basic && !x.fundItself;
  return {
    sales: company && v?.growth != null && f && figureRows(f, x.now).length ? v.growth * 100 : null,
    letter: company ? x.rating?.letter ?? null : null,
    boss: company && !!x.info?.filings, ask: company, next: x.next ?? null,
  };
}
