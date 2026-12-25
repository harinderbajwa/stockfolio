// The title and summary of a trade signal in trading terms, for "Technical detail" and for emails to
// someone who has not said if they own the stock. Only for the version with signals (see words.js).

import { roleById, TIMEFRAMES } from '../chart-rules/ladder.js';

/**
 * @param {any} L readLadder result
 * @param {(n: number) => string} fmt formats a price
 * @returns {{ title: string, summary: string }}
 */
export function ladderWords(L, fmt) {
  if (L.state === 'no-data') return { title: 'Not enough data', summary: L.missing };
  const [bias, setup, trigger] = ['bias', 'setup', 'trigger'].map(k => TIMEFRAMES[roleById[L.role][k]].label.toLowerCase());
  if (!L.side) return { title: 'Stand aside', summary: `The ${bias} chart is ranging, so there is no direction to trade with. Wait for it to trend.` };
  const up = L.side > 0, side = up ? 'Buy' : 'Downward', trend = up ? 'uptrend' : 'downtrend', p = L.plan, poi = L.poi;
  if (L.state === 'signal') return { title: `${side} signal`,
    summary: `${up ? 'Buy' : 'Turning down'} near ${fmt(p.entry)}. Wrong on a ${trigger} close ${up ? 'below' : 'above'} ${fmt(p.invalidation)}; first target ${fmt(p.targets[0])}.` };
  if (L.state === 'poor-rr') return { title: `${side} setup, poor reward`,
    summary: p.rr == null ? 'The trigger fired but there is no clear target in the loaded history.' : 'The trigger fired but the target or the next level is too close for the risk. Skip it or wait for a better price.' };
  if (L.state === 'wait-trigger') return { title: `${side} setup forming`,
    summary: `Price is at a ${setup} point of interest. Wait for a ${trigger} break of structure ${up ? 'up' : 'down'} before acting.` };
  return { title: 'Wait for a pullback',
    summary: poi ? `The ${bias} trend is ${trend}. Wait for price to come back to ${fmt(poi.lo)} to ${fmt(poi.hi)}; do not chase.` : `The ${bias} trend is ${trend}, but there is no zone to trade from yet. Do not chase.` };
}
