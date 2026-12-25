// What a member owns, and their numbers in words. It never says what to do: advice for the version with
// signals is in src/lib/advice/position.js. Pure functions, no I/O.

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

/** "up 12.3%" or "down 4.0%". */
export const gainWords = g => Math.abs(g) < 0.0005 ? 'level with what you paid' : `${g > 0 ? 'up' : 'down'} ${(Math.abs(g) * 100).toFixed(1)}%`;

/** "1 share", "12.5 shares". */
export const shareWords = n => `${n.toLocaleString('en-US', { maximumFractionDigits: 4 })} share${n === 1 ? '' : 's'}`;

/** Above this share of someone's stocks, one company gets a word of caution. */
export const HEAVY = N.heavy;
