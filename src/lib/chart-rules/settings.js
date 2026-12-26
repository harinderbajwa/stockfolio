// The numbers the signal rules use, in one place.
//
// engine.js, ladder.js and src/lib/advice read them from here, and the owner's rules
// page (/admin/rules) lists them from here, so what the page shows is always what the code does.
// Changing one changes signals and alert emails for every member.
//
//   rule   the rule it belongs to: an id in library.js, or an owner rule in catalog.js
//   unit   how to show it: 'x' times, '%' (stored as a share), 'candles', 'days', 'points' or 'breaks'

/** @typedef {{ rule: string, value: number, unit: 'x'|'%'|'candles'|'days'|'points'|'breaks', label: string }} Setting */

const DEFS = /** @type {const} */ ({
  /* which way is it going */
  swingSide: { rule: 'swing-points', value: 2, unit: 'candles', label: 'Candles on each side that must be lower (or higher) for a turning point' },
  swingSideShort: { rule: 'swing-points', value: 1, unit: 'candles', label: 'The same, on the big picture chart in the health check and on signal charts with a short history' },
  longHistory: { rule: 'swing-points', value: 120, unit: 'candles', label: 'A signal chart with this many candles or fewer has a short history' },
  minCandles: { rule: 'trend-by-swings', value: 30, unit: 'candles', label: 'Fewest candles needed to read a chart for a signal' },

  /* is this a good price */
  zoneBreaks: { rule: 'order-block', value: 8, unit: 'breaks', label: 'Latest breaks searched for a price area (signal)' },
  zoneSize: { rule: 'order-block', value: 2, unit: 'x', label: 'Largest price area, in typical candle sizes' },
  gapRecent: { rule: 'fair-value-gap', value: 60, unit: 'candles', label: 'How far back a gap still counts (signal)' },
  gapMin: { rule: 'fair-value-gap', value: 0.15, unit: 'x', label: 'Smallest gap that counts, in typical candle sizes (signal)' },
  healthGapRecent: { rule: 'fair-value-gap', value: 30, unit: 'candles', label: 'How far back a gap still counts (health check)' },
  healthGapMin: { rule: 'fair-value-gap', value: 0.2, unit: 'x', label: 'Smallest gap that counts, in typical candle sizes (health check)' },
  nearArea: { rule: 'pullback-needs-poi', value: 0.25, unit: 'x', label: 'How close the price must be to the area, in typical candle sizes' },
  touchedRecent: { rule: 'pullback-needs-poi', value: 30, unit: 'candles', label: 'A visit to the area still counts for this long, on the close-up chart' },
  zoneEdge: { rule: 'zone-scope', value: 0.25, unit: 'x', label: 'How close to the lowest low an area must be to count as the outer one, in typical candle sizes' },

  /* is this the right moment */
  triggerRecent: { rule: 'break-of-structure', value: 12, unit: 'candles', label: 'The turn must be this recent, on the close-up chart' },
  breakRecent: { rule: 'break-of-structure', value: 30, unit: 'candles', label: 'How long a break counts (health check)' },

  /* is it worth the risk */
  minReward: { rule: 'reward-to-risk', value: 2, unit: 'x', label: 'Smallest possible gain, compared with the possible loss' },
  minRoom: { rule: 'room-to-next-level', value: 2, unit: 'x', label: 'Smallest distance to the next strong level, compared with the possible loss' },
  strongLevel: { rule: 'level-strength', value: 3, unit: 'points', label: 'Points out of 5 that make a level strong' },
  levelWidth: { rule: 'level-strength', value: 0.5, unit: 'x', label: 'Turning points this close together are one level, in typical candle sizes' },
  sharpMove: { rule: 'level-strength', value: 5, unit: 'x', label: 'A move away counts as sharp from this many typical candle sizes' },

  /* owner advice */
  farExit: { rule: 'owner-watch-price', value: 0.2, unit: '%', label: 'The price to watch gets a word of caution when it is further below than this' },
  heavy: { rule: 'owner-one-stock', value: 0.25, unit: '%', label: 'Warn when one company is more than this share of the stocks entered' },

  /* health check */
  healthScore: { rule: 'health-score', value: 3, unit: 'points', label: 'Points needed for "Looking strong", or below zero for "Looking weak"' },
  sweepRecent: { rule: 'liquidity-sweep', value: 10, unit: 'candles', label: 'How recent it must be' },
  sweepLevelAge: { rule: 'liquidity-sweep', value: 120, unit: 'candles', label: 'Oldest high or low it can poke through' },
  forceBody: { rule: 'displacement', value: 2, unit: 'x', label: 'Size of the candle, compared with the average of the ten before' },
  forceClose: { rule: 'displacement', value: 0.3, unit: '%', label: 'It must close within this share of its range from the end' },
  forceRecent: { rule: 'displacement', value: 10, unit: 'candles', label: 'How recent it must be' },
  trapBody: { rule: 'big-candle-trap', value: 2.5, unit: 'x', label: 'Size of the candle, compared with the average of ten earlier ones' },
  trapWick: { rule: 'big-candle-trap', value: 0.35, unit: '%', label: 'Share of its range given back before the close' },
  trapBack: { rule: 'big-candle-trap', value: 0.5, unit: '%', label: 'Or the share of it the next candle took back' },
  fadeVolume: { rule: 'volume-fade', value: 0.8, unit: '%', label: 'Volume at the new high must be below this share of the last one' },
  fadeRecent: { rule: 'volume-fade', value: 40, unit: 'candles', label: 'How recent the new high must be' },
  divergencePoints: { rule: 'momentum-divergence', value: 3, unit: 'points', label: 'How much weaker the momentum score (RSI) must be' },
  divergenceRecent: { rule: 'momentum-divergence', value: 40, unit: 'candles', label: 'How recent the last high or low must be' },
  strongVolume: { rule: 'candle-delta', value: 1.3, unit: 'x', label: 'Volume that backs a rise, compared with the average of the 20 candles before' },
  twinDistance: { rule: 'double-top', value: 0.015, unit: '%', label: 'The two highs must be within this distance (the two lows of a double bottom too)' },
  twinGap: { rule: 'double-top', value: 5, unit: 'candles', label: 'Fewest candles between them (double bottom too)' },
  twinRecent: { rule: 'double-top', value: 60, unit: 'candles', label: 'How recent the second one must be (double bottom too)' },
  equalLevels: { rule: 'liquidity-pools', value: 0.3, unit: 'x', label: 'Highs this close count as equal, in typical candle sizes' },
  marketDrop: { rule: 'regime-sizing', value: 0.1, unit: '%', label: 'The market counts as weak when it is this far off its high' },
  marketAverage: { rule: 'regime-sizing', value: 200, unit: 'days', label: 'Or when it is below its average of this many days' },

  /* shown for information */
  newsRange: { rule: 'news-candle', value: 2.5, unit: 'x', label: 'Size of the last candle, compared with a typical one' },
  newsGap: { rule: 'news-candle', value: 1.5, unit: 'x', label: 'Or the jump at the open, compared with a typical candle' },
  timingAverage: { rule: 'index-timing', value: 21, unit: 'days', label: 'Length of the average' },
  timingDays: { rule: 'index-timing', value: 2, unit: 'days', label: 'Closes in a row on the same side' },
  clarityHold: { rule: 'structure-clarity', value: 5, unit: 'candles', label: 'A break must hold this long to count as clean' },

  /* shapes drawn on the chart (shapes.js) */
  shapeSwing: { rule: 'chart-shapes', value: 3, unit: 'candles', label: 'Candles on each side that must be lower (or higher) for a turning point' },
  shapeMin: { rule: 'chart-shapes', value: 20, unit: 'candles', label: 'Shortest shape' },
  shapeLevel: { rule: 'chart-shapes', value: 1.2, unit: 'x', label: 'Turning points this close count as the same price, in typical candle sizes (half of it for equal highs and lows)' },
  shapeHeight: { rule: 'chart-shapes', value: 3, unit: 'x', label: 'Smallest height of a range, in typical candle sizes (the other shapes must be taller)' },
  shapeSqueeze: { rule: 'chart-shapes', value: 0.6, unit: '%', label: 'A triangle must narrow to this share of its first height, or less' },
  shapeBreak: { rule: 'chart-shapes', value: 0.25, unit: 'x', label: 'How far past the line it must close to leave the shape, in typical candle sizes' },
  shapeRecent: { rule: 'chart-shapes', value: 15, unit: 'candles', label: 'How long a shape stays on the chart after the price leaves it' },
  shapeStale: { rule: 'chart-shapes', value: 40, unit: 'candles', label: 'A shape is dropped when its last turning point is older than this' },
  equalApart: { rule: 'chart-shapes', value: 15, unit: 'candles', label: 'Fewest candles between equal highs (or lows)' },
  cupShortest: { rule: 'chart-shapes', value: 35, unit: 'candles', label: 'Shortest cup' },
  cupLongest: { rule: 'chart-shapes', value: 250, unit: 'candles', label: 'Longest cup' },
  levelSide: { rule: 'price-levels', value: 5, unit: 'candles', label: 'Candles on each side that must be lower (or higher) for a turning point' },
  levelWidth: { rule: 'price-levels', value: 1, unit: 'x', label: 'Turning points this close count as the same price, in typical candle sizes' },
  levelApart: { rule: 'price-levels', value: 10, unit: 'candles', label: 'Fewest candles between the first and the last turn' },
  levelBreak: { rule: 'price-levels', value: 0.5, unit: 'x', label: 'How far past it a close must be to break it, in typical candle sizes' },
  levelFar: { rule: 'price-levels', value: 8, unit: 'x', label: 'Farthest from the price, in typical candle sizes' },
  levelMost: { rule: 'price-levels', value: 0.4, unit: '%', label: 'Farthest from the price, as a share of it' },
});

/** @typedef {keyof typeof DEFS} SettingKey */

/** @type {Record<SettingKey, Setting>} */
export const SETTINGS = DEFS;

/** Just the values, for the code that uses them. */
export const N = /** @type {Record<SettingKey, number>} */ (Object.fromEntries(Object.entries(DEFS).map(([k, d]) => [k, d.value])));
