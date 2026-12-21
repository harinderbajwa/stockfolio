// Advice that depends on whether the reader owns the stock.
//
// The chart analysis (readLadder in ladder.js) is the same for everyone. This file turns
// it into what to do: someone who does not own the stock can buy, wait or avoid; someone
// who does can hold, add more, take some profit or sell. The chart page and the alert
// emails both use it, so they always agree. It never changes a signal.

import { plainVerdict } from './plain.js';

/** @typedef {{ owns: boolean, paid: number | null }} Position */

/**
 * @typedef {object} Advice
 * @property {'buy'|'wait'|'avoid'|'add'|'hold'|'trim'|'lean'|'sell'|'none'} key
 * @property {string} state what the alert job remembers, to notice when the advice changes
 * @property {'up'|'down'|'wait'|'off'} tone
 * @property {string} icon
 * @property {string} title
 * @property {string} text
 * @property {number | null} exit price below which an owner should get out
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

/** An exit price further away than this gets a word of caution. */
const FAR_EXIT = 0.2;

/** Strong price above that is within one typical main-view move, or null. */
function ceilingNear(R, price) {
  const above = [...R.bias.levels.filter(l => l.score >= 3).map(l => l.price), ...R.bias.pools.above.slice(0, 1).map(s => s.p)].filter(p => p > price);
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
  if (L.side > 0) return L.state === 'signal' ? { ...base, key: 'buy', title: 'Good time to buy' } : { ...base, key: 'wait' };
  if (L.side < 0) return { ...base, key: 'avoid', tone: 'down', icon: '✕', title: 'Avoid for now',
    text: L.state === 'signal' ? 'It is going down overall, and another fall is starting.' : 'It is going down overall. Wait until it turns around before you buy.' };
  return { ...base, key: 'avoid' };
}

/** @returns {Advice} */
function ownerAdvice(L, R, pos, fmt) {
  const V = plainVerdict(L);
  if (L.state === 'no-data') {
    const c = [R.trigger, R.setup, R.bias].find(x => x?.ok)?.close;
    return { ...V, key: 'none', state: 'own-none', exit: null, aim: null, gain: pos.paid && c ? c / pos.paid - 1 : null, note: '' };
  }
  const B = R.bias, price = R.trigger.close;
  const gain = pos.paid ? price / pos.paid - 1 : null;
  const level = exitLevel(B);
  const broken = (B.rawTrend === 'up' && B.protBroken) || (level != null && price < level);
  const sellNote = gain != null && gain < 0 ? ' Selling at a loss is hard, but the price you paid does not change where it goes next.' : '';
  const out = (key, tone, icon, title, text, note, more = {}) =>
    ({ key, state: 'own-' + key, tone, icon, title, text, note: note.trim(), exit: null, aim: null, gain, ...more });

  if (L.side < 0) {
    if (L.state === 'signal') return out('sell', 'down', '▼', 'Sell signal', 'It is going down overall, and another fall is starting.', 'All four sell checks passed.' + sellNote);
    const close = L.state === 'wait-trigger';
    return out('lean', 'down', '▼', 'Think about selling', close
      ? 'It is going down overall, and it has bounced to a better price to sell at.'
      : 'It is going down overall. You could sell now, or wait for a small bounce to get a better price.',
      'This is not a good time to buy more.' + sellNote, close ? { state: 'own-lean-close' } : {});
  }
  if (broken) return out('sell', 'down', '▼', 'Sell signal',
    level != null && price < level ? `It fell below ${fmt(level)}, the level that was holding it up.` : 'It fell below the level that was holding it up.',
    'Getting out here keeps a small fall from turning into a big one.' + sellNote);
  const farNote = level != null && 1 - level / price > FAR_EXIT ? ' It is a long way down, so sell sooner if that is more than you can accept losing.' : '';
  if (!L.side) return out('hold', 'wait', '◷', 'Hold, do not add', 'The price has no clear direction, so there is no reason to buy more yet.',
    level != null ? 'The exit price is the bottom of its recent range. Below it, a bigger fall is more likely.' + farNote : '', { exit: level });

  const aim = L.plan?.targets[0] ?? null, more = { exit: level, aim };
  const exitNote = level != null ? 'The exit price is the last low this rise is built on. Below it, the rise is probably over.' + farNote : '';
  if (L.state === 'signal') return out('add', 'up', '▲', 'Hold, or add more', 'It is going up overall, and the price is starting to move up again.', exitNote, more);
  const top = ceilingNear(R, price);
  if (top != null && (gain == null || gain * pos.paid >= R.setup.atr)) return out('trim', 'wait', '◐', 'Consider taking some profit',
    `It is close to ${fmt(top)}, a price where it has turned back before. ${gain == null ? 'If you are ahead, selling' : 'Selling'} a part locks in some gain.`,
    'It is still going up overall, so there is no need to sell everything. ' + exitNote, { ...more, aim: top });
  if (L.state === 'wait-trigger') return out('hold', 'up', '●', 'Hold', 'It is going up overall. If you want more, wait until the price starts to turn up.', exitNote, { ...more, state: 'own-hold-close' });
  return out('hold', 'up', '●', 'Hold', 'It is going up overall, but this is not a good price to buy more at.', exitNote, more);
}

/** "up 12.3%" or "down 4.0%". */
export const gainWords = g => Math.abs(g) < 0.0005 ? 'level with what you paid' : `${g > 0 ? 'up' : 'down'} ${(Math.abs(g) * 100).toFixed(1)}%`;
