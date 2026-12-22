// How often each rule matters, measured on past prices. Shown on the owner's rules page.
//
// Measured Dec 22 2026 on 50 large US stocks plus SPY and QQQ, by running the real rules at evenly
// spaced past moments: 3,120 for each holding time (day: 5 weeks, short and medium: 1 year, long: 5 years)
// and 5,200 for each in the health check (long: about 5 years; medium the same). Measure again after changing a rule or a number in settings.js.
// It says how often a rule comes into play, not whether it makes money.

export const MEASURED = 'December 22, 2026';

/** Out of 100 checks, how many stopped at each step, and how many became a signal. */
export const STEPS = {
  direction: { day: 36, short: 42, medium: 45, long: 38 },
  price: { day: 10, short: 4, medium: 5, long: 9 },
  moment: { day: 28, short: 30, medium: 27, long: 28 },
  risk: { day: 18, short: 19, medium: 17, long: 19 },
  signal: { day: 7, short: 5, medium: 6, long: 6 },
};

/** rule id -> what was counted, and how many of 100 checks, by holding time. */
export const BY_HOLDING = {
  'trend-by-swings': { what: 'Stops a signal because the highs and lows are mixed', day: 29, short: 33, medium: 35, long: 32 },
  'protected-level': { what: 'Stops a signal because the key level just broke', day: 8, short: 9, medium: 10, long: 5 },
  'range-filter': { what: 'Stops a signal, for either of the two reasons above', day: 36, short: 42, medium: 45, long: 38 },
  'top-down': { what: 'The main view went the same way as the big picture', day: 22, short: 28, medium: 18, long: 28 },
  'order-block': { what: 'This was the price area used', day: 16, short: 8, medium: 15, long: 14 },
  'fair-value-gap': { what: 'This was the price area used', day: 47, short: 49, medium: 39, long: 48 },
  'pullback-needs-poi': { what: 'Stops a signal because the price is not in an area', day: 10, short: 4, medium: 5, long: 9 },
  'break-of-structure': { what: 'The turn was a move onward in the same direction', day: 14, short: 15, medium: 12, long: 14 },
  'choch-vs-mss': { what: 'The turn was a change of direction', day: 12, short: 9, medium: 11, long: 11 },
  'reward-to-risk': { what: 'Stops a signal: too little to gain, or no clear price to aim for', day: 16, short: 17, medium: 16, long: 18 },
  'room-to-next-level': { what: 'The only thing that stops a signal', day: 2, short: 2, medium: 1, long: 1 },
  'owner-warning': { what: 'The advice owners got', day: 15, short: 12, medium: 10, long: 7 },
  'owner-falling': { what: 'The advice owners got', day: 33, short: 24, medium: 18, long: 21 },
  'owner-take-profit': { what: 'The advice owners got', day: 7, short: 11, medium: 6, long: 8 },
  'owner-add': { what: 'The advice owners got', day: 3, short: 2, medium: 4, long: 3 },
};

/** Health check: rule id -> how many of 100 checks would have a different answer without it, by holding time. */
export const HEALTH = {
  'choch-vs-mss': { day: 20, short: 19, medium: 19, long: 20 },
  'top-down': { day: 22, short: 17, medium: 19, long: 18 },
  'regime-sizing': { day: 18, short: 17, medium: 20, long: 17 },
  'liquidity-sweep': { day: 10, short: 11, medium: 12, long: 9 },
  'trend-by-swings': { day: 11, short: 8, medium: 12, long: 11 },
  'retest': { day: 9, short: 9, medium: 10, long: 10 },
  'break-of-structure': { day: 10, short: 8, medium: 11, long: 8 },
  'order-block': { day: 8, short: 8, medium: 10, long: 10 },
  'displacement': { day: 7, short: 8, medium: 8, long: 8 },
  'breaker-block': { day: 4, short: 6, medium: 6, long: 6 },
  'mitigation-block': { day: 3, short: 4, medium: 5, long: 5 },
  'momentum-divergence': { day: 3, short: 3, medium: 2, long: 2 },
  'protected-level': { day: 1, short: 2, medium: 2, long: 1 },
  'premium-discount': { day: 2, short: 1, medium: 2, long: 2 },
  'big-candle-trap': { day: 1, short: 0, medium: 1, long: 0 },
  'volume-fade': { day: 0, short: 0, medium: 1, long: 1 },
  'candle-delta': { day: 0, short: 0, medium: 0, long: 0 },
};
