// Plain-English wording for the chart page.
//
// The engine and the ladder speak in trading terms. This file turns their results into
// words a first-time investor can follow. The chart page shows three levels of detail:
//   0  the answer: one verdict, one sentence, the prices that matter
//   1  the reasons, in everyday words (this file)
//   2  the full technical read, exactly as the engine words it
// It only rewords results. It never changes a signal.

import { N } from './settings.js';

/**
 * What testing showed about downward signals (Dec 2026: 164 large US stocks, daily prices
 * 1995 to 2026). Returns after them matched other stocks on the same days, so they are
 * worded as warnings to look into and never as advice to sell.
 */
export const WARNING_CAVEAT = 'In our tests, stocks did about as well after this warning as at other times, so it is not a reason to sell by itself.';

/**
 * The same for buy signals (Dec 2026, same stocks and years, medium and long holding times; the
 * shorter ones were not tested): returns after them matched other stocks on the same days.
 */
export const BUY_CAVEAT = 'In our tests on longer holding times, stocks did no better after this signal than other stocks did, so first be sure you want to own it.';

/**
 * How far back the signal's direction looks, by role id. It comes from the last two highs and lows on
 * the big picture chart; on 12 large US stocks (Dec 2026) those went back 2 to 6 days, 3 to 6 weeks,
 * 2 to 9 months and 1 to 2.5 years. Say the period wherever a direction is given: a stock can fall for
 * days while it rises for months.
 */
export const PERIOD = { day: 'the last few days', short: 'the last few weeks', medium: 'the last few months', long: 'the last couple of years' };

/** Title of an owner's advice while the stock falls without a new warning. */
export const fallingTitle = role => `Falling over ${PERIOD[role]}`;

/**
 * The verdict for a ladder result (readLadder in ladder.js).
 * @param {any} L
 * @returns {{ tone: 'up'|'down'|'wait'|'off', icon: string, title: string, text: string }}
 */
export function plainVerdict(L) {
  const buy = L.side > 0, period = PERIOD[L.role];
  switch (L.state) {
    case 'signal':
      return buy
        ? { tone: 'up', icon: '▲', title: 'Buy signal', text: 'All four checks passed and the price is starting to move up. ' + BUY_CAVEAT }
        : { tone: 'down', icon: '▼', title: 'Warning: falling trend', text: `It has been falling over ${period}, and the price has started to move down again. ${WARNING_CAVEAT}` };
    case 'poor-rr':
      return { tone: 'off', icon: '✕', title: 'Skip this one', text: L.plan?.rr == null
        ? 'The timing looks right, but there is no clear price to aim for.'
        : L.plan.rr >= N.minReward ? `The timing looks right, but a price where it often stops is in the way${buy ? ' above' : ' below'}.`
        : `The timing looks right, but the possible ${buy ? 'gain' : 'fall'} is too small for the risk.` };
    case 'wait-trigger':
      return { tone: 'wait', icon: '◷', title: buy ? 'Wait, it is close' : 'Wait, do not buy yet', text: buy
        ? 'The price is in a good area to buy, but it has not started to turn up yet.'
        : `It has been falling over ${period}. It has bounced to a price where sellers stepped in before.` };
    case 'wait-pullback':
      return { tone: 'wait', icon: '◷', title: buy ? 'Going up, but not cheap today' : 'Wait, do not buy yet', text: buy
        ? `It has been rising over ${period}, but the price has run ahead. It may dip, or it may keep going without you.`
        : `It has been falling over ${period}.` };
    case 'stand-aside':
      return { tone: 'off', icon: '–', title: 'Stay out for now', text: `The price has had no clear direction over ${period}.` };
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
        : L.plan.rr >= N.minReward ? 'A price where it often stops is close by, so the move may end early.' : 'The possible reward is less than twice the risk.' },
  ];
}

/** Everyday names for the three charts of a holding time. */
export const VIEW_NAMES = { bias: 'Big picture', setup: 'Main view', trigger: 'Close-up' };
export const TREND_WORDS = { up: 'going up', down: 'going down', range: 'sideways' };

/**
 * Plain names for the health verdict of readChart in engine.js. The signal goes by the direction and this
 * by many smaller signs, so the two can differ. Then the title says so, and never sounds like the opposite advice.
 * @param {any} r
 * @param {number} [side] which way the signal says the price has been going: 1, -1 or 0
 */
export function plainHealth(r, side = 0) {
  if (r.bias > 0 && side < 0) return { tone: 'wait', title: 'Falling, with some good signs', short: 'Some good signs' };
  if (r.bias < 0 && side > 0) return { tone: 'wait', title: 'Rising, with some warning signs', short: 'Some warnings' };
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
  'big-candle-trap': ['A big recent drop did not hold.', 'A big recent jump did not hold.'],
  'volume-fade': ['Fewer people were selling at the last low.', 'Fewer people were buying at the last high.'],
  'momentum-divergence': ['The selling is losing strength.', 'The buying is losing strength.'],
  'order-block': ZONE, 'breaker-block': ZONE, 'mitigation-block': ZONE,
  'premium-discount': ['The price is in the cheaper half of its recent range.', 'The price is in the pricier half of its recent range while the trend is down.'],
  'regime-sizing': ['The overall market is healthy.', 'The overall market is weak, which drags most stocks down.'],
};

// How long things take on the charts each holding time reads (readHealth in ladder.js): the last
// ten candles of the main view, its last candle, and one candle after another on the big picture.
const PACE = {
  day: { recent: 'last few hours', last: 'last 15 minutes', step: 'Hour by hour' },
  short: { recent: 'last week', last: 'last few hours', step: 'Day by day' },
  medium: { recent: 'last two weeks', last: 'last day', step: 'Week by week' },
  long: { recent: 'last ten weeks', last: 'last week', step: 'Month by month' },
};

/**
 * One plain sentence for a finding that points up or down.
 * @param {{ rule: string, dir: number, title: string }} f
 * @param {string} [role] the holding time it was read for
 */
export function plainSign(f, role = 'medium') {
  const T = PACE[role], up = f.dir > 0;
  if (f.rule === 'displacement') return `There was a strong ${up ? 'jump up' : 'drop'} in the ${T.recent}.`;
  if (f.rule === 'candle-delta') return up ? `The ${T.last} ended strong, with lots of buying.` : `The price rose in the ${T.last}, but faded before the end.`;
  if (f.rule === 'top-down') return `${T.step}, the price is going ${up ? 'up' : 'down'}.`;
  if (/failed$/i.test(f.title) && SIGNS[f.rule] === ZONE)
    return f.dir > 0 ? 'The price pushed up through an area where sellers stepped in before.' : 'The price fell through an area where buyers stepped in before.';
  if (f.rule === 'retest') {
    if (/failed/i.test(f.title)) return f.dir > 0 ? 'It fell below a key level but climbed right back.' : 'It rose above a key level but could not stay there.';
    return f.dir > 0 ? 'It broke above a key level, and that level is holding it up.' : 'It broke below a key level and could not get back above it.';
  }
  const w = SIGNS[f.rule];
  return w ? w[f.dir > 0 ? 0 : 1] : f.title + '.';
}

/** How a stock's price is moving against its 50 and 200-day averages. The page headline when there is no signal to go by. */
export function plainTrend(c, s50, s200) {
  const a50 = s50 != null && c > s50, a200 = s200 != null && c > s200;
  if (s50 == null) return 'has only a short price history';
  if (s200 == null) return a50 ? 'has been rising lately' : 'has been falling lately';
  if (a50 && a200) return 'is going up';
  if (!a50 && !a200) return 'is going down';
  return a200 ? 'is dipping, but still up overall' : 'is bouncing, but still down overall';
}

/**
 * The page headline. It gives the same direction as the signal, so the two never contradict each other.
 * `more` explains a stock that went the other way in recent months. It stays empty for the medium role,
 * whose signal already looks at those months.
 * @param {any} L readLadder result
 * @param {number} c last daily close
 * @param {number | null} s50 50-day average
 * @param {number | null} s200 200-day average
 * @returns {{ text: string, more: string }}
 */
export function plainHeadline(L, c, s50, s200) {
  if (L.state === 'no-data') return { text: plainTrend(c, s50, s200), more: '' };
  const period = PERIOD[L.role], months = s50 == null || s200 == null ? 0 : c > s50 && c > s200 ? 1 : c <= s50 && c <= s200 ? -1 : 0;
  return {
    text: L.side ? `has been ${L.side > 0 ? 'rising' : 'falling'} over ${period}` : `has had no clear direction over ${period}`,
    more: L.role !== 'medium' && L.side && months === -L.side
      ? `In recent months it has been ${months > 0 ? 'rising' : 'falling'}. The signal goes by ${period} because you picked “${HOLD[L.role]}”.` : '',
  };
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

const NOT_SELL = 'Check if your reasons for owning it still hold. The warning is not a reason to sell by itself.';
const REVIEW = 'Check why you own it';
const BUY_TODO = 'If you already wanted to own it, you could buy, all at once or in parts. It can still fall, so only use money you can leave in.';
const WAIT = 'Nothing for now. If you want to buy it, look again in a few days.';
// The title of a signal -> [what it means, what you can do, the same in a few words], for someone new
// to investing. The last one is always on the page, so only titles that do not say what to do have it.
// It never says to sell: in our test, selling on these signals did worse than holding.
const EXPLAIN = {
  // for owners (position.js)
  'Warning: the rise has broken': ['The price was climbing in steps: up, a small dip, then higher again. Now it has dropped below its last dip, so the climb may be over.', NOT_SELL, REVIEW],
  'Warning: new low': ['The price kept going up and down between two levels. Now it has dropped below the bottom one, where buyers used to step in.', NOT_SELL, REVIEW],
  'Warning: falling trend': ['The price is going down in steps: each bounce stops lower than the last one. It has just started another step down.', NOT_SELL, REVIEW],
  ...Object.fromEntries(Object.keys(PERIOD).map(role => [fallingTitle(role), ['The price is going down in steps: each bounce stops lower than the last one.', 'No need to rush. The chart gives no reason to buy more until it turns around.', 'Do not buy more, no rush to sell']])),
  'Consider taking some profit': ['The price is still climbing, but it is close to a level where it has turned back before.', 'If you are ahead, you could sell a part to keep some of the gain. There is no need to sell it all.'],
  'Hold, do not add': ['The price is moving sideways, so the chart does not show where it goes next.', 'Keep what you have. Wait for a clear direction before buying more.'],
  'Hold': ['The price is climbing overall, but there is no signal to buy more right now.', 'Keep what you have. Nothing else to do for now.'],
  'Hold, or add more': ['The price is climbing overall, and after a pause it has started to go up again.', 'Keep what you have. If you planned to buy more, the chart supports it, but it can still fall.'],
  // for everyone else
  'The chart looks good': ['The price is climbing overall, and after a pause it has started to go up again. It does not tell you how the stock will do next.', BUY_TODO, 'Buy only if you already wanted it'],
  'Buy signal': ['The price is climbing overall, and after a pause it has started to go up again. It does not tell you how the stock will do next.', BUY_TODO],
  'Skip this one': ['The price has started to move, but there is little to gain compared with what you could lose.', WAIT],
  'Wait, it is close': ['The price is climbing overall and has dipped to a good level, but it has not turned back up yet.', 'Wait until it starts to rise again before you buy.'],
  'Going up, but not cheap today': ['The price is climbing overall, but it is well above the area where buyers stepped in before. In our tests it came back there within three months only about half the time, and people who waited paid 1 to 2% more on average.', 'If you want to own it, you could buy a part now instead of waiting for a dip that may not come.', 'Buy a part, or wait for a dip'],
  'Wait, do not buy yet': ['The price is going down in steps: each bounce stops lower than the last one.', 'Wait until it turns around before you buy.'],
  'Avoid for now': ['The price is going down in steps: each bounce stops lower than the last one.', 'Wait until it turns around before you buy.'],
  'Stay out for now': ['The price is moving sideways, so the chart does not show where it goes next.', WAIT],
  'Not enough history': ['We need more past prices to judge this stock for the holding time you picked.', 'Try a shorter holding time, or look again later.', 'Try a shorter holding time'],
};

/**
 * A signal explained for someone new to investing, shown when they point at it or tap the question mark.
 * @param {string} title
 * @returns {{ means: string, todo: string, short: string } | null} `short` is '' when the title already says what to do
 */
export function explainSignal(title) {
  const e = Object.hasOwn(EXPLAIN, title) ? EXPLAIN[title] : null;
  return e && { means: e[0], todo: e[1], short: e[2] ?? '' };
}

/* ---------- shapes drawn on the chart (shapes.js) ---------- */

/** What testing showed about these shapes (Dec 2026: 164 large US stocks, daily prices 1995 to 2026). */
export const SHAPE_CAVEAT = 'This helps you read the chart. It does not tell you what comes next: in our tests, stocks did no better after a shape like this than at other times.';

// kind -> [title, what traders call it, what it means]
const SHAPES = {
  'range': ['Stuck between two prices', 'a range, or rectangle', 'Buyers keep stepping in near the bottom line and sellers near the top line. Neither side is winning yet.'],
  'triangle-rising': ['Getting squeezed under a ceiling', 'an ascending triangle', 'Sellers keep stepping in at the same price, but each dip stops higher than the last one. The price is running out of room.'],
  'triangle-falling': ['Getting squeezed onto a floor', 'a descending triangle', 'Buyers keep stepping in at the same price, but each bounce stops lower than the last one. The price is running out of room.'],
  'triangle-even': ['The swings are getting smaller', 'a symmetrical triangle', 'Each bounce stops lower and each dip stops higher. Buyers and sellers are closing in on one price, and it can leave either way.'],
  'head-top': ['Three peaks, the middle one highest', 'head and shoulders', 'The price climbed to a new high, but the next climb stopped lower. The line under the dips is the one people watch.'],
  'head-bottom': ['Three dips, the middle one lowest', 'an upside-down head and shoulders', 'The price fell to a new low, but the next fall stopped higher. The line over the bounces is the one people watch.'],
  'cup': ['A long dip, then back to the old high', 'a cup with a handle', 'The price sank slowly, climbed back to where it started, then paused. The old high is the line people watch.'],
  'equal-highs': ['It keeps stopping at the same high', 'a double top', 'Sellers stepped in at about this price each time, so people watch whether it can get past it.'],
  'equal-lows': ['It keeps bouncing off the same low', 'a double bottom', 'Buyers stepped in at about this price each time, so people watch whether it holds.'],
};

/**
 * A shape in plain words.
 * @param {import('./shapes.js').Shape} s
 * @param {(price: number) => string} f
 * @param {(candle: number) => string} day the date of a candle
 * @returns {{ title: string, text: string, term: string, means: string, watch: { label: string, price: number }[] }}
 */
export function plainShape(s, f, day) {
  let [title, term, means] = SHAPES[s.kind];
  const turns = s.touches.length === 3 ? 'three times' : 'twice', line = s.broke > 0 ? s.above : s.below;
  if (s.kind === 'equal-highs') { title = `It stopped at the same high ${turns}`; if (s.touches.length === 3) term = 'a triple top'; }
  if (s.kind === 'equal-lows') { title = `It bounced off the same low ${turns}`; if (s.touches.length === 3) term = 'a triple bottom'; }
  if (s.state === 'up' || s.state === 'down') {
    if (s.kind === 'range') title = `It ${s.broke > 0 ? 'rose' : 'fell'} out of its range`;
    if (s.kind.startsWith('triangle')) title = `The squeeze ended with a move ${s.state}`;
  }
  const since = `since ${day(s.from)}`;
  const text = s.state === 'up' || s.state === 'down' ? `On ${day(s.brokeAt)} it closed ${s.broke > 0 ? 'above' : 'below'} the line, which is now near ${f(line)}.`
    : s.state === 'back' ? `It closed ${s.broke > 0 ? 'above' : 'below'} the line on ${day(s.brokeAt)}, but has come back since. The line is near ${f(line)}.`
      : s.kind === 'range' ? `It has gone back and forth ${since}.`
        : s.kind.startsWith('triangle') ? `It has been moving between two lines that are closing in ${since}.`
          : s.kind === 'equal-highs' ? `The high is near ${f(s.above)}. The first time was ${day(s.from)}.`
            : s.kind === 'equal-lows' ? `The low is near ${f(s.below)}. The first time was ${day(s.from)}.`
              : `It has been forming ${since}.`;
  const watch = s.state === 'forming' ? [s.above != null && { label: 'It leaves the shape above', price: s.above }, s.below != null && { label: s.above != null ? 'or below' : 'It leaves the shape below', price: s.below }].filter(x => !!x) : [];
  return { title, text, term, means, watch };
}
