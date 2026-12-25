// When to offer "Buy in parts" (chart-rules/parts.js). Only for the version with signals (see words.js).

/**
 * Whether to offer it: the stock is going up overall, the advice does not say to stay away, and
 * the holding time is long enough for three monthly parts.
 * @param {{ side: number, state: string }} L readLadder result
 * @param {{ key: string } | null} A advice, or null when they have not said if they own it
 * @param {string} role
 */
export const offerParts = (L, A, role) => (role === 'medium' || role === 'long') && L.side > 0
  && ['signal', 'wait-trigger', 'wait-pullback'].includes(L.state) && (!A || ['buy', 'wait', 'add', 'hold'].includes(A.key));
