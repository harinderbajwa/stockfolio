// The owner's advice from candles, to compare it before and after an earnings report. Only for the
// version with signals (see words.js); factsAt in chart-rules/facts.js is the same without advice.

import { barsFor, readFrame, readLadder } from '../chart-rules/ladder.js';
import { adviseFor } from './position.js';

/**
 * The advice for an owner, from the same rules as the Trade signal card.
 * @param {import('../chart-rules/effects.js').Src} src @param {{ bias: string, setup: string, trigger: string }} role @param {any} pos @param {(n: number) => string} fmt
 */
export function signalAt(src, role, pos, fmt) {
  const frame = tf => readFrame(barsFor(tf, src), tf);
  const R = { bias: frame(role.bias), setup: frame(role.setup), trigger: frame(role.trigger) };
  return adviseFor(readLadder(R, role, { fmt }), R, pos, fmt);
}
