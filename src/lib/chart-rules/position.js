// Advice that depends on whether the reader owns the stock.
//
// The chart analysis (readLadder in ladder.js) is the same for everyone. This file turns
// it into what to do: someone who does not own the stock can buy, wait or avoid; someone
// who does can hold, add more or take some profit, and is warned when the trend turns down.
// The warning is not advice to sell: see WARNING_CAVEAT in plain.js. The chart page and the alert
// emails both use it, so they always agree. It never changes a signal.

import { plainVerdict, fallingTitle, PERIOD, WARNING_CAVEAT } from './plain.js';
import { N } from './settings.js';

/**
 * What a member told us about one stock. Only `owns` is required.
 * @typedef {object} Position
 * @property {boolean} owns
 * @property {number | null} paid price paid per share
 * @property {number | null} shares how many they own
 * @property {number | null} budget how much (more) they would put into this stock
 */

/**
 * What to go by when a stock is also in the member's connected Robinhood account. The account
 * says whether they own it, how many and (if it knows) the price paid; the rest is what they
 * typed. Without an import it is just what they typed.
 * @param {Position | null | undefined} typed
 * @param {{ shares: number, paid: number | null } | null | undefined} imported
 * @returns {Position | null}
 */
export function mergePosition(typed, imported) {
  if (!imported) return typed ?? null;
  return { owns: true, paid: imported.paid ?? typed?.paid ?? null, shares: imported.shares, budget: typed?.budget ?? null };
}

/**
 * @typedef {object} Advice
 * @property {'buy'|'wait'|'avoid'|'add'|'hold'|'trim'|'lean'|'warn'|'none'} key
 * @property {string} state what the alert job remembers, to notice when the advice changes
 * @property {'up'|'down'|'wait'|'off'} tone
 * @property {string} icon
 * @property {string} title
 * @property {string} text
 * @property {number | null} exit price an owner should watch: below it the trend has broken
 * @property {number | null} aim next price the rise may reach
 * @property {number | null} gain owner's gain or loss as a share of the price paid
 * @property {string} note why, in one or two plain sentences ('' when there is nothing to add)
 */

/**
 * The level that keeps an owner in, read from the big-picture chart. In a rise it is the
 * low the last high was built on, and it only moves up while the rise lasts. Otherwise it
 * is the floor of the last two swing lows.
 * @param {any} B readFrame result for the bias chart
 */
export function exitLevel(B) {
  if (!B?.ok) return null;
  if (B.rawTrend === 'up' && B.protected) return B.protected.p;
  const lows = B.swings.filter(s => s.type === 'L').slice(-2).map(s => s.p);
  return lows.length ? Math.min(...lows) : null;
}

/** What an owner can do with a warning that does not predict the next move. */
const CHECK_WHY = 'Check whether your reasons for owning it still hold, and how much you could accept losing.';

/** An exit price further away than this gets a word of caution. */
const FAR_EXIT = N.farExit;

/** Strong price above that is within one typical main-view move, or null. */
function ceilingNear(R, price) {
  const above = [...R.bias.levels.filter(l => l.score >= N.strongLevel).map(l => l.price), ...R.bias.pools.above.slice(0, 1).map(s => s.p)].filter(p => p > price);
  const next = above.length ? Math.min(...above) : null;
  return next != null && next - price <= R.setup.atr ? next : null;
}

/**
 * What to do, given the ladder result and the reader's position.
 * @param {any} L readLadder result
 * @param {{ bias: any, setup: any, trigger: any }} R the readFrame results it came from
 * @param {Position | null | undefined} pos null when the reader has not said
 * @param {(n: number) => string} fmt formats a price
 * @returns {Advice | null} null when the reader has not said: show the general verdict
 */
export function adviseFor(L, R, pos, fmt) {
  if (!pos) return null;
  return pos.owns ? ownerAdvice(L, R, pos, fmt) : buyerAdvice(L);
}

/** @returns {Advice} */
function buyerAdvice(L) {
  const V = plainVerdict(L), base = { ...V, state: L.state, exit: null, aim: null, gain: null, note: '' };
  if (L.state === 'no-data') return { ...base, key: 'none' };
  if (L.side > 0) return L.state === 'signal' ? { ...base, key: 'buy', title: 'The chart looks good' } : { ...base, key: 'wait' };
  if (L.side < 0) return { ...base, key: 'avoid', tone: 'down', icon: '✕', title: 'Avoid for now',
    text: L.state === 'signal' ? `It has been falling over ${PERIOD[L.role]}, and another fall is starting.` : `It has been falling over ${PERIOD[L.role]}. Wait until it turns around before you buy.` };
  return { ...base, key: 'avoid' };
}

/** @returns {Advice} */
function ownerAdvice(L, R, pos, fmt) {
  const V = plainVerdict(L), period = PERIOD[L.role];
  if (L.state === 'no-data') {
    const c = [R.trigger, R.setup, R.bias].find(x => x?.ok)?.close;
    return { ...V, key: 'none', state: 'own-none', exit: null, aim: null, gain: pos.paid && c ? c / pos.paid - 1 : null, note: '' };
  }
  const B = R.bias, price = R.trigger.close;
  const gain = pos.paid ? price / pos.paid - 1 : null;
  const level = exitLevel(B);
  const broken = (B.rawTrend === 'up' && B.protBroken) || (level != null && price < level);
  const sellNote = gain != null && gain < 0 ? ' The price you paid does not change where it goes next.' : '';
  const out = (key, tone, icon, title, text, note, more = {}) =>
    ({ key, state: 'own-' + key, tone, icon, title, text, note: note.trim(), exit: null, aim: null, gain, ...more });

  if (L.side < 0) {
    if (L.state === 'signal') return out('warn', 'down', '▼', 'Warning: falling trend', `It has been falling over ${period}, and the price has started to move down again. ${WARNING_CAVEAT}`, CHECK_WHY + sellNote);
    const close = L.state === 'wait-trigger';
    return out('lean', 'down', '▼', fallingTitle(L.role), close
      ? 'It has bounced to a price where it may turn down again.'
      : 'Each bounce has stopped lower than the last one.',
      'The chart gives no reason to buy more yet. ' + CHECK_WHY + sellNote, close ? { state: 'own-lean-close' } : {});
  }
  if (broken) return out('warn', 'down', '▼', level != null && price < level && B.rawTrend !== 'up' ? 'Warning: new low' : 'Warning: the rise has broken',
    (level != null && price < level ? `It fell below ${fmt(level)}, the level that was holding it up.` : 'It fell below the level that was holding it up.') + ' ' + WARNING_CAVEAT,
    CHECK_WHY + sellNote);
  const farNote = level != null && 1 - level / price > FAR_EXIT ? ' It is a long way down, so decide for yourself how much you can accept losing.' : '';
  if (!L.side) return out('hold', 'wait', '◷', 'Hold, do not add', `The price has had no clear direction over ${period}, so there is no reason to buy more yet.`,
    level != null ? 'The price to watch is the bottom of its recent range.' + farNote : '', { exit: level });

  const aim = L.plan?.targets[0] ?? null, more = { exit: level, aim };
  const exitNote = level != null ? 'The price to watch is the last low this rise is built on. Below it, the upward pattern is broken.' + farNote : '';
  if (L.state === 'signal') return out('add', 'up', '▲', 'Hold, or add more', `It has been rising over ${period}, and the price is starting to move up again.`, exitNote, more);
  const top = ceilingNear(R, price);
  if (top != null && (gain == null || gain * pos.paid >= R.setup.atr)) return out('trim', 'wait', '◐', 'Consider taking some profit',
    `It is close to ${fmt(top)}, a price where it has turned back before. ${gain == null ? 'If you are ahead, selling' : 'Selling'} a part locks in some gain.`,
    `It has been rising over ${period}, so there is no need to sell everything. ` + exitNote, { ...more, aim: top });
  if (L.state === 'wait-trigger') return out('hold', 'up', '●', 'Hold', `It has been rising over ${period}. If you want more, wait until the price starts to turn up.`, exitNote, { ...more, state: 'own-hold-close' });
  return out('hold', 'up', '●', 'Hold', L.state === 'wait-pullback' ? `It has been rising over ${period}, but the price has run ahead. If you want more, you could buy in parts.`
    : `It has been rising over ${period}, but this is not a good price to buy more at.`, exitNote, more);
}

/** An owner's advice in a word or two, for lists. The full title is on the chart page. */
const SIGNAL_WORDS = { add: 'Hold or add', hold: 'Hold', trim: 'Take some profit', lean: 'Falling', warn: 'Warning', none: 'No signal' };
/** @param {{ key: string, tone: string }} A */
export const signalWords = A => A.key === 'hold' && A.tone === 'wait' ? 'Hold, don\'t add' : SIGNAL_WORDS[A.key] ?? A.title;

/** "up 12.3%" or "down 4.0%". */
export const gainWords = g => Math.abs(g) < 0.0005 ? 'level with what you paid' : `${g > 0 ? 'up' : 'down'} ${(Math.abs(g) * 100).toFixed(1)}%`;

/** "1 share", "12.5 shares". */
export const shareWords = n => `${n.toLocaleString('en-US', { maximumFractionDigits: 4 })} share${n === 1 ? '' : 's'}`;

/**
 * What the money someone would invest means today, in plain words. It follows the advice:
 * when the advice is not to buy, it says to keep the money rather than how to spend it.
 * @param {any} L readLadder result
 * @param {Advice | null} A
 * @param {Position | null} pos
 * @param {(n: number) => string} fmt
 * @returns {string} '' when there is nothing to say
 */
export function budgetAdvice(L, A, pos, fmt) {
  if (!A || !pos?.budget || L.state === 'no-data') return '';
  const money = fmt(pos.budget), keep = `Keep your ${money} for now. This is not a good time to buy${pos.owns ? ' more' : ''}.`;
  if (L.side <= 0 || !['buy', 'wait', 'add', 'hold'].includes(A.key)) return keep;
  const buys = price => { const n = Math.floor(pos.budget / price); return n ? `buys about ${shareWords(n)}` : 'buys less than one share, which only some brokers allow'; };
  if (L.state === 'wait-pullback') {
    const start = `You do not have to put in all ${money} at once: you could start with a part.`;
    if (!L.poi) return start;
    const at = Math.min(L.poi.hi, L.plan?.entry ?? L.poi.hi);
    return `${start} If the price comes down to ${fmt(at)}, ${money} ${buys(at)}, but it may not get there.`;
  }
  if (!L.plan || !['signal', 'wait-trigger'].includes(L.state)) return keep;
  const { entry, invalidation } = L.plan, n = Math.floor(pos.budget / entry) || pos.budget / entry;
  return `${L.state === 'signal' ? '' : 'Not yet, but at today\'s price '}${L.state === 'signal' ? 'Your' : 'your'} ${money} ${buys(entry)}. `
    + `If it goes wrong and you get out at ${fmt(invalidation)}, you would lose about ${fmt(n * (entry - invalidation))}. A sudden drop can cost more.`;
}

/**
 * What testing showed about falling below these prices (Dec 2026: 164 large US stocks, daily prices
 * 1995 to 2026, medium and long holding times). Over the next 60 trading days the stocks did about as
 * well as others; 9 in 10 closed above the price again and 3 in 10 closed another 10% or more lower.
 */
const FALL_TEST = 'In our tests, about 9 in 10 stocks were back above a price like this within three months, and about 3 in 10 fell another 10% or more. So selling there limits a loss. It does not earn more on average.';
const FALL_UNTESTED = 'Selling there limits a loss. We have not tested whether it earns more for a holding time this short.';

/**
 * What to do if the price falls below each price on the card, highest price first. The get-out price
 * belongs to shares bought now; the price to watch belongs to shares the reader already had.
 * @param {any} L readLadder result
 * @param {Advice | null} A
 * @param {Position | null | undefined} pos
 * @param {{ plan: boolean, help: boolean, heavy: boolean }} on
 *   plan: the get-out price is on the card; help: "Help me decide" can open for this stock; heavy: see weightAdvice
 * @returns {{ steps: { price: number, title: string, text: string }[], test: string }}
 */
export function belowAdvice(L, A, pos, on) {
  const owns = !!pos?.owns, steps = [];
  if (on.plan && L.side > 0 && L.plan) steps.push(owns
    ? { price: L.plan.invalidation, title: 'Sell only the shares you buy now',
      text: 'That keeps the loss on them small. Keep the shares you already had: this price is not about them. If you did not buy more, there is nothing to do. Do not buy again until you see “Hold, or add more” here.' }
    : { price: L.plan.invalidation, title: 'If you bought, sell',
      text: `That keeps the loss small. If you did not buy, there is nothing to do. Do not buy until you see “${A ? 'The chart looks good' : 'Buy signal'}” here again.` });
  if (owns && A?.exit != null) steps.push({ price: A.exit, title: 'Stop buying, and look again at the shares you have',
    text: (L.side > 0 ? 'A fall that far breaks the rise' : 'A fall that far takes it out of its recent range') + ', but it is not a reason to sell everything. '
      + (on.heavy ? 'This stock is a large part of the stocks you entered, so selling a part is the safer choice.' : 'If a bigger fall would hurt you, sell a part. If not, you can keep holding.')
      + (on.help ? ' “Help me decide” will appear here to take you through it.' : '') });
  return { steps: steps.sort((a, b) => b.price - a.price), test: L.role === 'medium' || L.role === 'long' ? FALL_TEST : FALL_UNTESTED };
}

/** Above this share of someone's stocks, one company gets a word of caution. */
export const HEAVY = N.heavy;

/**
 * How much of someone's money sits in one stock, counting only what they entered.
 * @param {string} sym
 * @param {{ share: number, fund: boolean } | null} w
 * @returns {{ heavy: boolean, text: string } | null}
 */
export function weightAdvice(sym, w) {
  if (!w) return null;
  const heavy = !w.fund && w.share > HEAVY, text = `${sym} is ${Math.round(w.share * 100)}% of the stocks you entered here.`;
  return { heavy, text: heavy ? `${text} That is a lot in one company. If it falls hard, so do your savings.` : text };
}
