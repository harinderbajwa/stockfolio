// What a chart did, in words that are the same for everyone. Used in the version where members write
// their own plans (src/lib/plans.ts): it reads the same signal as the rest of the site, but never says
// what to do, and does not depend on who owns the stock. Pure functions, no I/O.
import { barsFor, readFrame, readLadder } from './ladder.js';
import { PERIOD } from './plain.js';

/**
 * @param {any} L readLadder result
 * @returns {{ key: 'up' | 'flat' | 'down' | 'none', tone: 'up' | 'wait' | 'down' | 'off', icon: string, title: string, text: string }}
 */
export function factVerdict(L) {
  const period = PERIOD[L.role];
  if (L.state === 'no-data') return { key: 'none', tone: 'off', icon: '?', title: 'Too new to read', text: 'There are not enough past prices for this holding time.' };
  if (!L.side) return { key: 'flat', tone: 'wait', icon: '◷', title: 'No clear direction', text: `Its last highs and lows over ${period} point different ways.` };
  const up = L.side > 0, fired = L.state === 'signal';
  return up
    ? { key: 'up', tone: 'up', icon: '▲', title: fired ? 'Rising again after a pause' : 'Rising', text: `It has been rising over ${period}${fired ? ', and after a pause it has started to go up again' : ''}.` }
    : { key: 'down', tone: 'down', icon: '▼', title: fired ? 'Falling, with a new step down' : 'Falling', text: `It has been falling over ${period}${fired ? ', and it has just started another step down' : ''}.` };
}

/** The same from candles by source interval, as signalAt in effects.js takes them. */
export function factsAt(src, role, fmt) {
  const frame = tf => readFrame(barsFor(tf, src), tf);
  return factVerdict(readLadder({ bias: frame(role.bias), setup: frame(role.setup), trigger: frame(role.trigger) }, role, { fmt }));
}
