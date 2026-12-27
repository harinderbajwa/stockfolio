// Stockfolio charting rules library, version 2.
//
// Learned from two batches of short charting videos (Dec 2026): 43 in Charting.zip (v01..v43)
// and 53 in Archive.zip (b01..b53). Version 2 adds the time frame ladder rules used by ladder.js. The source videos
// are listed in SOURCES in src/app/admin/rules/lessons.js, and every rule names the videos it came from.
// The library is plain data so it can be read by the chart engine (engine.js), shown in
// the app, and later handed to a model as context when news, earnings and analyst
// ratings are added to the analysis.
//
// This is what the engine needs: which rules there are and how much each one counts. The lessons
// themselves say what traders do, so they are apart, in src/app/admin/rules/lessons.js, for the owner's rules page.
//
// Fields
//   id          stable key, used by engine.js findings
//   name        shown to members, so it says what the rule looks at and never what to do
//   category    structure | liquidity | momentum | zones | patterns | timeframes | risk | context | orderflow
//   auto        'yes'     the engine checks it on daily candles
//               'partial' the engine checks an approximation
//               'no'      needs intraday, order-flow or outside data; kept for later
//   weight      1 to 3: how much evidence it adds when combined with other rules
//   sources     video ids from SOURCES

export const LIBRARY_VERSION = 2;

export const RULES = [
  /* ---------- structure ---------- */
  {
    id: 'swing-points', name: 'Swing highs and lows', category: 'structure', auto: 'yes', weight: 1,
    sources: ['v22', 'v36'],
  },
  {
    id: 'trend-by-swings', name: 'Trend from swings', category: 'structure', auto: 'yes', weight: 2,
    sources: ['v36', 'v22'],
  },
  {
    id: 'protected-level', name: 'Protected low or high', category: 'structure', auto: 'yes', weight: 2,
    sources: ['v25', 'v32', 'v37'],
  },
  {
    id: 'break-of-structure', name: 'Break of structure', category: 'structure', auto: 'yes', weight: 2,
    sources: ['v26', 'v11', 'v25', 'v39'],
  },
  {
    id: 'choch-vs-mss', name: 'Change of character vs market structure shift', category: 'structure', auto: 'yes', weight: 3,
    sources: ['v11', 'v23', 'b08'],
  },

  /* ---------- liquidity ---------- */
  {
    id: 'liquidity-pools', name: 'Buy-side and sell-side liquidity', category: 'liquidity', auto: 'yes', weight: 1,
    sources: ['v27', 'v26'],
  },
  {
    id: 'liquidity-sweep', name: 'Sweep vs breakout', category: 'liquidity', auto: 'yes', weight: 2,
    sources: ['v16', 'v27', 'b33', 'b34', 'b36'],
  },
  {
    id: 'draw-on-liquidity', name: 'Targets are the next pools', category: 'liquidity', auto: 'yes', weight: 1,
    sources: ['v01', 'v26', 'v32'],
  },

  /* ---------- momentum ---------- */
  {
    id: 'displacement', name: 'Displacement (three tests)', category: 'momentum', auto: 'yes', weight: 2,
    sources: ['v38', 'v09'],
  },
  {
    id: 'big-candle-trap', name: 'A big candle is not displacement', category: 'momentum', auto: 'yes', weight: 1,
    sources: ['v09', 'v15'],
  },
  {
    id: 'volume-fade', name: 'New high on fading volume', category: 'momentum', auto: 'yes', weight: 1,
    sources: ['v17'],
  },
  {
    id: 'momentum-divergence', name: 'Price up, momentum down', category: 'momentum', auto: 'yes', weight: 2,
    sources: ['v28'],
  },
  {
    id: 'candle-delta', name: 'Green candle, selling inside', category: 'momentum', auto: 'partial', weight: 1,
    sources: ['v06', 'b19', 'b50'],
  },

  /* ---------- zones ---------- */
  {
    id: 'order-block', name: 'Order block', category: 'zones', auto: 'yes', weight: 2,
    sources: ['v18', 'v20', 'v26', 'v02', 'b37', 'b08'],
  },
  {
    id: 'breaker-block', name: 'Breaker block', category: 'zones', auto: 'yes', weight: 2,
    sources: ['v21', 'v13', 'v24'],
  },
  {
    id: 'mitigation-block', name: 'Mitigation block', category: 'zones', auto: 'yes', weight: 1,
    sources: ['v30', 'v24'],
  },
  {
    id: 'fair-value-gap', name: 'Fair value gap', category: 'zones', auto: 'yes', weight: 1,
    sources: ['v32', 'v38', 'b22', 'b25'],
  },
  {
    id: 'retest', name: 'Retest: held, failed or undecided', category: 'zones', auto: 'yes', weight: 2,
    sources: ['v39', 'v35', 'v03', 'b33', 'b34', 'b46'],
  },
  {
    id: 'premium-discount', name: 'Premium and discount', category: 'zones', auto: 'yes', weight: 1,
    sources: ['v32', 'v24'],
  },

  /* ---------- patterns ---------- */
  {
    id: 'double-top', name: 'Double top', category: 'patterns', auto: 'yes', weight: 2,
    sources: ['v19', 'v27'],
  },
  {
    id: 'double-bottom', name: 'Double bottom and its neckline', category: 'patterns', auto: 'yes', weight: 2,
    sources: ['v12'],
  },
  {
    id: 'trendline-fakeout', name: 'Trendline break fakeout', category: 'patterns', auto: 'no', weight: 1,
    sources: ['v42'],
  },
  {
    id: 'bump-and-run', name: 'Bump and run bottom', category: 'patterns', auto: 'no', weight: 1,
    sources: ['v29'],
  },
  {
    id: 'breakout-is-a-question', name: 'A breakout is a question', category: 'patterns', auto: 'yes', weight: 2,
    sources: ['v03', 'v39', 'b34', 'b53'],
  },

  /* ---------- timeframes ---------- */
  {
    id: 'top-down', name: 'Top-down: where, which way, the turn', category: 'timeframes', auto: 'partial', weight: 3,
    sources: ['v10', 'v25', 'v37', 'b30', 'b32', 'b38', 'b09'],
  },
  {
    id: 'power-of-three', name: 'Power of three (accumulate, manipulate, distribute)', category: 'timeframes', auto: 'no', weight: 1,
    sources: ['v05', 'v07', 'b49'],
  },
  {
    id: 'weekly-shape', name: 'Which day makes the low of the week', category: 'timeframes', auto: 'no', weight: 1,
    sources: ['v41'],
  },

  /* ---------- risk and plan ---------- */
  {
    id: 'invalidation-first', name: 'Where this read is wrong', category: 'risk', auto: 'yes', weight: 1,
    sources: ['v33', 'v32'],
  },
  {
    id: 'reward-to-risk', name: 'Reward compared with risk', category: 'risk', auto: 'yes', weight: 1,
    sources: ['v40', 'v26', 'v14', 'b26', 'b28', 'b33', 'b46'],
  },
  {
    id: 'regime-sizing', name: 'State of the overall market', category: 'risk', auto: 'partial', weight: 2,
    sources: ['v12', 'b06'],
  },
  {
    id: 'news-candle', name: 'News-sized candle', category: 'risk', auto: 'partial', weight: 1,
    sources: ['v15', 'v03', 'b35'],
  },
  {
    id: 'alerts-and-repaint', name: 'Alerts and repainting indicators', category: 'risk', auto: 'no', weight: 1,
    sources: ['v43', 'v34', 'b14'],
  },

  /* ---------- context for later correlation ---------- */
  {
    id: 'macro-backdrop', name: 'Backdrop behind a breakout', category: 'context', auto: 'no', weight: 2,
    sources: ['v03'],
  },
  {
    id: 'rates-and-breadth', name: 'Rates, oil and breadth vs the equity rally', category: 'context', auto: 'no', weight: 1,
    sources: ['v08'],
  },
  /* ---------- added in version 2 (batch b01..b53) ---------- */
  {
    id: 'level-strength', name: 'Level strength score', category: 'zones', auto: 'yes', weight: 1,
    sources: ['b32', 'b33'],
  },
  {
    id: 'zone-scope', name: 'Internal vs swing zone', category: 'zones', auto: 'yes', weight: 1,
    sources: ['b08'],
  },
  {
    id: 'pullback-needs-poi', name: 'A pullback needs a point of interest', category: 'zones', auto: 'yes', weight: 1,
    sources: ['b22', 'b37'],
  },
  {
    id: 'room-to-next-level', name: 'Room to the next level', category: 'risk', auto: 'yes', weight: 1,
    sources: ['b32'],
  },
  {
    id: 'structure-clarity', name: 'Choppy means the wrong time frame', category: 'timeframes', auto: 'yes', weight: 1,
    sources: ['b32'],
  },
  {
    id: 'range-filter', name: 'No trend signals in a range', category: 'momentum', auto: 'yes', weight: 1,
    sources: ['b45', 'b30'],
  },
  {
    id: 'index-timing', name: 'Index above its 21-day EMA', category: 'context', auto: 'yes', weight: 1,
    sources: ['b06'],
  },
  {
    id: 'absorption', name: 'Absorption', category: 'orderflow', auto: 'no', weight: 2,
    sources: ['b03', 'b05', 'b11', 'b13', 'b29', 'b31', 'b49'],
  },
  {
    id: 'stacked-imbalance', name: 'Stacked imbalance', category: 'orderflow', auto: 'no', weight: 2,
    sources: ['b42', 'b44', 'b53', 'b24', 'b46'],
  },
  {
    id: 'point-of-control', name: 'Point of control and stacked POC', category: 'orderflow', auto: 'no', weight: 1,
    sources: ['b26', 'b36', 'b51', 'b52'],
  },
];

/** How many videos the rules were learned from, duplicates left out. Their titles are in SOURCES in src/app/admin/rules/lessons.js. */
export const LESSON_VIDEOS = 94;

export const ruleById = Object.fromEntries(RULES.map(r => [r.id, r]));
