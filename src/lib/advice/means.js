// "What this means for you" with our advice in it. Only for the version with signals (see words.js).
// The lines are those of chart-rules/means.js; this rewords the ones that say what to do.

import { candleOf, readMeans, upDown } from '../chart-rules/means.js';
import { WARNING_CAVEAT } from './words.js';

/** An owner is also told when the price fell through the level that held it up, or came close to one where it turned back before. */
function trendLine(line, { L, A }) {
  const S = L.side, long = L.role === 'medium' || L.role === 'long', broke = A?.key === 'warn' && S >= 0;
  if (L.state === 'no-data') return line;
  if (broke) return { ...line, head: 'It fell below a price that was holding it up', text: `${A.text.replace(WARNING_CAVEAT, '').trim()} That is a reason to check why you own it.`,
    tag: long ? { word: 'Tested, does not predict', ok: false } : line.tag,
    test: long ? 'No, it does not predict. After our warnings, prices did about as well as at other times (164 large US stocks, 1995 to 2026).' : 'Not tested for a holding time this short. For longer ones it did not predict the price.' };
  return { ...line, text: A?.key === 'trim' ? A.text : S > 0 ? line.text : line.text.replace(/\.$/, ', so no reason to buy more yet.'),
    test: line.test.replace('After a fall like this', 'After our warnings').replace('After a rise like this', 'After our buy signals') };
}

function changeLine(line, { L, A, pos, bias, exact, now }) {
  const S = L.side, exit = pos?.owns ? A?.exit : null, warned = A?.key === 'warn' && S >= 0;
  if (S < 0) return { ...line, text: line.text.replace('would end this fall.', 'would end this warning.') };
  if (warned) return { ...line, text: 'A new pair of higher highs and higher lows would end this warning.', used: line.used.slice(0, 1) };
  const at = exit ?? (S && bias?.ok && !bias.protBroken ? bias.protected?.p : null);
  if (at == null) return line;
  const used = [line.used[0], ['The price to watch', `${exact(at)}, ${upDown(at / now - 1)} from now`]];
  if (S > 0) return { ...line, text: `A ${candleOf(bias)} that ends below ${exact(at)} would break the rise this goes by${exit != null ? ', and turn this into a warning to look again' : ''}.`, used };
  return { ...line, text: `A fall below ${exact(at)}, the bottom of its recent range, would turn this into a warning to look again. Two higher highs and lows in a row would make it a rise.`, used };
}

/** @param {any} x what readMeans takes, with `A`, the owner's or buyer's advice (adviseFor in position.js) */
export function readAdvice(x) {
  const M = readMeans(x);
  return { sum: M.sum.replace('which is a lot in one company.', 'which is a lot in one company, so put new money elsewhere.'), lines: M.lines.map(l => l.id === 'trend' ? trendLine(l, x) : l.id === 'change' ? changeLine(l, x) : l) };
}
