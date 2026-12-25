// The alert email for someone who has not said if they own the stock. Only for the version with
// signals (see words.js).

import { ladderWords } from './ladder.js';

/**
 * @param {'signal' | 'forming'} kind
 * @param {string} symbol
 * @param {any} L readLadder result
 * @param {(n: number) => string} fmt formats a price
 * @returns {{ title: string, text: string, note: string, rows: [string, string][] }}
 */
export function signalMail(kind, symbol, L, fmt) {
  const { title, summary } = ladderWords(L, fmt), p = L.plan, targets = [...new Set(p ? p.targets.map(fmt) : [])].slice(0, 2);
  return {
    title, note: summary,
    text: kind === 'signal' ? `${title} on ${symbol}: the trigger has fired, so this is the time to act if you trade it.`
      : `${title} on ${symbol}: price is at the point of interest. Not time to act yet; you will get another email when the trigger fires.`,
    rows: p ? [
      [kind === 'signal' ? 'Entry' : 'Price now', fmt(p.entry)],
      [p.side > 0 ? 'Wrong below' : 'Wrong above', fmt(p.invalidation)],
      ...(targets.length ? [/** @type {[string, string]} */ (['Targets', targets.join(', ')])] : []),
      ...(p.rr != null ? [/** @type {[string, string]} */ (['Reward to risk', `${p.rr.toFixed(1)} to 1`])] : []),
    ] : [],
  };
}
