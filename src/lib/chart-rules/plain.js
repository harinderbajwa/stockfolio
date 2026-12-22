// Plain-English wording for the chart page.
//
// The engine and the ladder speak in trading terms. This file turns their results into
// words a first-time investor can follow. The chart page shows three levels of detail:
//   0  the answer: one verdict, one sentence, the prices that matter
//   1  the reasons, in everyday words (this file)
//   2  the full technical read, exactly as the engine words it
// It only rewords results. It never changes a signal.

/**
 * What testing showed about downward signals (Dec 2026: 164 large US stocks, daily prices
 * 1995 to 2026). Returns after them matched other stocks on the same days, so they are
 * worded as warnings to look into and never as advice to sell.
 */
export const WARNING_CAVEAT = 'In our tests, stocks did about as well after this warning as at other times, so it is not a reason to sell by itself.';

/**
 * The verdict for a ladder result (readLadder in ladder.js).
 * @param {any} L
 * @returns {{ tone: 'up'|'down'|'wait'|'off', icon: string, title: string, text: string }}
 */
export function plainVerdict(L) {
  const buy = L.side > 0;
  switch (L.state) {
    case 'signal':
      return buy
        ? { tone: 'up', icon: '▲', title: 'Buy signal', text: 'All four checks passed and the price is starting to move up.' }
        : { tone: 'down', icon: '▼', title: 'Warning: falling trend', text: 'It is going down overall, and the price has started to move down again. ' + WARNING_CAVEAT };
    case 'poor-rr':
      return { tone: 'off', icon: '✕', title: 'Skip this one', text: L.plan?.rr == null
        ? 'The timing looks right, but there is no clear price to aim for.'
        : L.plan.rr >= 2 ? `The timing looks right, but a price where it often stops is in the way${buy ? ' above' : ' below'}.`
        : `The timing looks right, but the possible ${buy ? 'gain' : 'fall'} is too small for the risk.` };
    case 'wait-trigger':
      return { tone: 'wait', icon: '◷', title: buy ? 'Wait, it is close' : 'Wait, do not buy yet', text: buy
        ? 'The price is in a good area to buy, but it has not started to turn up yet.'
        : 'It is going down overall. It has bounced to a price where sellers stepped in before.' };
    case 'wait-pullback':
      return { tone: 'wait', icon: '◷', title: buy ? 'Wait for a lower price' : 'Wait, do not buy yet', text: buy
        ? 'It is going up overall, but this is not a good price to buy at.'
        : 'It is going down overall.' };
    case 'stand-aside':
      return { tone: 'off', icon: '–', title: 'Stay out for now', text: 'The price has no clear direction, up or down.' };
    default:
      return { tone: 'off', icon: '?', title: 'Not enough history', text: 'There are not enough past prices to judge this stock for the holding time you picked.' };
  }
}

/**
 * The four checks behind a verdict. ok is true, false, or null when it is not checked yet.
 * @param {any} L
 */
export function plainChecks(L) {
  if (L.state === 'no-data') return [];
  const buy = L.side > 0, dir = L.side !== 0;
  const placed = ['signal', 'poor-rr', 'wait-trigger'].includes(L.state);
  const fired = ['signal', 'poor-rr'].includes(L.state);
  return [
    { name: 'Clear direction', ok: dir, text: dir ? `The big picture is going ${buy ? 'up' : 'down'}.` : 'The big picture is moving sideways.' },
    { name: 'Good price', ok: dir ? placed : null, text: !dir ? 'Checked once there is a direction.'
      : placed ? `The price is in, or just came from, an area where ${buy ? 'buyers' : 'sellers'} stepped in before.`
      : L.poi ? `The price is still away from the area where ${buy ? 'buyers' : 'sellers'} stepped in before.`
      : `There is no nearby area where ${buy ? 'buyers' : 'sellers'} clearly stepped in before.` },
    { name: 'Right moment', ok: placed ? fired : null, text: !placed ? 'Checked once the price is right.'
      : fired ? `The price has started to turn ${buy ? 'up' : 'down'}.` : `The price has not turned ${buy ? 'up' : 'down'} yet.` },
    { name: 'Worth the risk', ok: fired ? L.state === 'signal' : null, text: !fired ? 'Checked once the moment is right.'
      : L.state === 'signal' ? 'You could make at least twice what you would risk.'
      : L.plan?.rr == null ? 'There is no clear price to aim for.'
        : L.plan.rr >= 2 ? 'A price where it often stops is close by, so the move may end early.' : 'The possible reward is less than twice the risk.' },
  ];
}

/** Everyday names for the three charts of a holding time. */
export const VIEW_NAMES = { bias: 'Big picture', setup: 'Main view', trigger: 'Close-up' };
export const TREND_WORDS = { up: 'going up', down: 'going down', range: 'sideways' };

/** Plain names for the health verdict of readChart in engine.js. */
export function plainHealth(r) {
  if (r.bias > 0) return { tone: 'up', title: 'Looking strong' };
  if (r.bias < 0) return { tone: 'down', title: 'Looking weak' };
  return { tone: 'wait', title: 'Mixed picture' };
}

const ZONE = ['The price is holding in an area where buyers stepped in before.', 'The price is in an area where sellers stepped in before.'];
// rule id -> [wording when it points up, wording when it points down]
const SIGNS = {
  'trend-by-swings': ['The price keeps making higher highs and higher lows.', 'The price keeps making lower highs and lower lows.'],
  'protected-level': ['The price rose above a level that was holding it down.', 'The price fell below a level that was holding it up.'],
  'break-of-structure': ['The price pushed past its last high.', 'The price dropped past its last low.'],
  'choch-vs-mss': ['The recent fall may be ending.', 'The recent rise may be ending.'],
  'liquidity-sweep': ['It dipped to a new low, then buyers pushed it back up.', 'It poked above an old high, then sellers pushed it back down.'],
  'displacement': ['There was a strong jump up in the last two weeks.', 'There was a strong drop in the last two weeks.'],
  'big-candle-trap': ['A big recent drop did not hold.', 'A big recent jump did not hold.'],
  'volume-fade': ['Fewer people were selling at the last low.', 'Fewer people were buying at the last high.'],
  'momentum-divergence': ['The selling is losing strength.', 'The buying is losing strength.'],
  'candle-delta': ['The last day ended strong, with lots of buying.', 'The last day was up, but it faded before the close.'],
  'order-block': ZONE, 'breaker-block': ZONE, 'mitigation-block': ZONE,
  'premium-discount': ['The price is in the cheaper half of its recent range.', 'The price is in the pricier half of its recent range while the trend is down.'],
  'double-top': ['It stopped at the same high twice, then recovered.', 'It stopped at the same high twice, then fell.'],
  'double-bottom': ['It bounced off the same low twice, then rose.', 'It bounced off the same low twice, then slipped.'],
  'top-down': ['Week by week, the price is going up.', 'Week by week, the price is going down.'],
  'regime-sizing': ['The overall market is healthy.', 'The overall market is weak, which drags most stocks down.'],
};

/**
 * One plain sentence for a finding that points up or down.
 * @param {{ rule: string, dir: number, title: string }} f
 */
export function plainSign(f) {
  if (/failed$/i.test(f.title) && SIGNS[f.rule] === ZONE)
    return f.dir > 0 ? 'The price pushed up through an area where sellers stepped in before.' : 'The price fell through an area where buyers stepped in before.';
  if (f.rule === 'retest') {
    if (/failed/i.test(f.title)) return f.dir > 0 ? 'It fell below a key level but climbed right back.' : 'It rose above a key level but could not stay there.';
    return f.dir > 0 ? 'It broke above a key level, and that level is holding it up.' : 'It broke below a key level and could not get back above it.';
  }
  const w = SIGNS[f.rule];
  return w ? w[f.dir > 0 ? 0 : 1] : f.title + '.';
}

/** One plain sentence about how a stock's price is moving, for the page headline. */
export function plainTrend(c, s50, s200) {
  const a50 = s50 != null && c > s50, a200 = s200 != null && c > s200;
  if (s50 == null) return 'has only a short price history';
  if (s200 == null) return a50 ? 'has been rising lately' : 'has been falling lately';
  if (a50 && a200) return 'is going up';
  if (!a50 && !a200) return 'is going down';
  return a200 ? 'is dipping, but still up overall' : 'is bouncing, but still down overall';
}

export const momentumWord = r => r >= 70 ? 'has risen fast, may cool off' : r <= 30 ? 'has fallen fast, may bounce' : 'neither rushed up nor down';

/**
 * The overall market in plain words, from marketRegime in ladder.js.
 * @param {any} r
 */
export function plainMarket(r) {
  const parts = [];
  if (r.timing) parts.push(`Big technology stocks are ${r.timing.side > 0 ? 'above' : 'below'} their recent average.`);
  if (r.trend) parts.push(`The 500 largest US companies are ${r.trend.above ? 'above' : 'below'} their long-term average.`);
  return { word: r.tone > 0 ? 'healthy' : r.tone < 0 ? 'weak' : 'mixed', text: parts.join(' ') };
}

/** Holding times as people say them, by role id. */
export const HOLD = { day: 'Within a day', short: 'Days to weeks', medium: '1 to 6 months', long: '6 months or more' };
