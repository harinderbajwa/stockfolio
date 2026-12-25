// What to do, in everyday words: the verdict of the Trade signal card, its four checks, and the
// explanation behind each title. Only for the version with signals. Everything in src/lib/advice tells
// people what they could do, so nothing in src/lib/chart-rules, and no page or email of the version where
// members write their own plans, may import it (scripts/check-wording.mjs stops the build if one does).
// It only rewords what the ladder found (readLadder in chart-rules/ladder.js). It never changes a signal.

import { PERIOD } from '../chart-rules/plain.js';
import { N } from '../chart-rules/settings.js';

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
        : { tone: 'down', icon: '▼', title: 'Warning: falling trend', text: `Falling over ${period}, and moving down again. ${WARNING_CAVEAT}` };
    case 'poor-rr':
      return { tone: 'off', icon: '✕', title: 'Skip this one', text: L.plan?.rr == null
        ? 'The timing looks right, but there is no clear price to aim for.'
        : L.plan.rr >= N.minReward ? `The timing looks right, but a price where it often stops is in the way${buy ? ' above' : ' below'}.`
        : `The timing looks right, but the possible ${buy ? 'gain' : 'fall'} is too small for the risk.` };
    case 'wait-trigger':
      return { tone: 'wait', icon: '◷', title: buy ? 'Wait, it is close' : 'Wait, do not buy yet', text: buy
        ? 'The price is in a good area to buy, but it has not started to turn up yet.'
        : `Falling over ${period}. It bounced to a price where sellers stepped in before.` };
    case 'wait-pullback':
      return { tone: 'wait', icon: '◷', title: buy ? 'Going up, but not cheap today' : 'Wait, do not buy yet', text: buy
        ? `Rising over ${period}, but the price has run ahead. It may dip, or keep going without you.`
        : `Falling over ${period}.` };
    case 'stand-aside':
      return { tone: 'off', icon: '–', title: 'Stay out for now', text: `No clear direction over ${period}.` };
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
