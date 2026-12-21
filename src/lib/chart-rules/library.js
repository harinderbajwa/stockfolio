// Stockfolio charting rules library, version 1.
//
// Learned from the first batch of 43 short charting videos (Dec 2026). The source videos
// are listed in SOURCES at the bottom, and every rule names the videos it came from.
// The library is plain data so it can be read by the chart engine (engine.js), shown in
// the app, and later handed to a model as context when news, earnings and analyst
// ratings are added to the analysis.
//
// Fields
//   id          stable key, used by engine.js findings
//   category    structure | liquidity | momentum | zones | patterns | timeframes | risk | context
//   summary     the rule in one sentence
//   detect      how to see it on a chart
//   read        what it suggests when it is there
//   invalidate  what proves the read wrong (always a close, never a wick)
//   caveat      the limit the videos themselves stress ("the honest part")
//   auto        'yes'     the engine checks it on daily candles
//               'partial' the engine checks an approximation
//               'no'      needs intraday, order-flow or outside data; kept for later
//   weight      1 to 3: how much evidence it adds when combined with other rules
//   sources     video ids from SOURCES

export const LIBRARY_VERSION = 1;

/** Principles every read follows. They come up in almost every lesson. */
export const PRINCIPLES = [
  'A chart shows odds, not the future. Technical analysis says how stretched something is and where to look, never what happens next.',
  'Closes decide, wicks do not. A level is broken, held or reclaimed by a candle body close on the time frame you are reading.',
  'Nothing is a signal on its own. Weight comes from several pieces agreeing in order: structure, liquidity taken, force, a zone, a retest.',
  'Read the bigger time frame first. A break on a small chart inside a bigger trend is usually a pullback.',
  'Write the invalidation and the target before acting, and only act when the target is at least twice the risk.',
  'A level that held before is not a promise. Every return is a new test.',
];

export const RULES = [
  /* ---------- structure ---------- */
  {
    id: 'swing-points', name: 'Swing highs and lows', category: 'structure', auto: 'yes', weight: 1,
    summary: 'A swing low is a candle whose low is below the lows of the candles on both sides; a swing high is the mirror.',
    detect: 'Three candles; compare wicks, not bodies. The newest extreme is not a swing until the next candle closes and confirms it.',
    read: 'Swings are the map every other rule uses. Connect them into a zigzag to read the trend.',
    invalidate: 'Not applicable; it is a definition.',
    caveat: 'A swing low shows where price turned, not that it will hold next time. A big red candle is not a low if the next candle goes lower.',
    sources: ['v22', 'v36'],
  },
  {
    id: 'trend-by-swings', name: 'Trend from swings', category: 'structure', auto: 'yes', weight: 2,
    summary: 'Higher highs and higher lows is an uptrend; lower highs and lower lows is a downtrend; mixed swings is a range.',
    detect: 'Compare each swing high with the previous swing high and each swing low with the previous swing low.',
    read: 'A pullback is part of the trend. An uptrend stays intact while price turns up above the last swing low, however many red candles there are.',
    invalidate: 'Uptrend: a close below the protected (last confirmed) swing low. Downtrend: a close above the protected swing high.',
    caveat: 'A trend says what price has been doing, not how long it keeps doing it. Calling a range a range is also a reading.',
    sources: ['v36', 'v22'],
  },
  {
    id: 'protected-level', name: 'Protected low or high', category: 'structure', auto: 'yes', weight: 2,
    summary: 'The swing the whole move depends on: in an uptrend the low that launched the last higher high.',
    detect: 'In an uptrend, the swing low before the latest higher high. In a downtrend, the swing high before the latest lower low.',
    read: 'While it holds on a closing basis the trend is intact; it is the natural invalidation line for trend trades.',
    invalidate: 'A candle body closing beyond it.',
    caveat: 'Price can drift a long way toward it without reaching it.',
    sources: ['v25', 'v32', 'v37'],
  },
  {
    id: 'break-of-structure', name: 'Break of structure', category: 'structure', auto: 'yes', weight: 2,
    summary: 'A candle body closes beyond the last swing high (bullish) or swing low (bearish).',
    detect: 'Body close beyond the swing. A wick through it is not a break.',
    read: 'In the direction of the trend it confirms continuation; against it, it is a first warning.',
    invalidate: 'A close back on the other side of the broken swing.',
    caveat: 'A break on a small time frame can be just a pullback on the bigger one.',
    sources: ['v26', 'v11', 'v25', 'v39'],
  },
  {
    id: 'choch-vs-mss', name: 'Change of character vs market structure shift', category: 'structure', auto: 'yes', weight: 3,
    summary: 'A change of character is any small crack in a trend; a market structure shift is a sweep, then a body close through the swing that launched it, with force.',
    detect: 'Shift (bearish): price takes an old high or equal highs and closes back below, then a body closes below the swing low that launched the push into the sweep, on displacement candles. Bullish is the mirror.',
    read: 'A shift is strong evidence the trend may be turning and tells you where to look. A change of character alone is only a warning.',
    invalidate: 'A close back beyond the swept extreme.',
    caveat: 'Price often comes back into the move before going on, and sometimes the old trend simply resumes.',
    sources: ['v11', 'v23'],
  },

  /* ---------- liquidity ---------- */
  {
    id: 'liquidity-pools', name: 'Buy-side and sell-side liquidity', category: 'liquidity', auto: 'yes', weight: 1,
    summary: 'Stops and breakout orders rest above obvious highs (buy-side) and below obvious lows (sell-side); equal highs or lows stack them.',
    detect: 'Mark untouched swing highs and lows, and especially two or more highs or lows at about the same price.',
    read: 'Pools are where price is likely to be drawn and are the natural targets. The name says which orders wait there, not which way price goes.',
    invalidate: 'A pool stops being a target once price has traded through it.',
    caveat: 'Nobody can see these orders; the map is inferred from where traders usually put them. Equal highs are a magnet, not a wall.',
    sources: ['v27', 'v26'],
  },
  {
    id: 'liquidity-sweep', name: 'Sweep vs breakout', category: 'liquidity', auto: 'yes', weight: 2,
    summary: 'A wick through a pool that closes back inside is a sweep; a body close beyond it that holds is a breakout.',
    detect: 'Price trades past the high or low, then the same candle or the next one closes back on the original side.',
    read: 'A sweep of a clear pool, followed by a change of character or break of structure the other way, is evidence of a turn.',
    invalidate: 'A body close beyond the swept level that holds.',
    caveat: 'A sweep alone does not promise a reversal.',
    sources: ['v16', 'v27'],
  },
  {
    id: 'draw-on-liquidity', name: 'Targets are the next pools', category: 'liquidity', auto: 'yes', weight: 1,
    summary: 'Name the near and far pool before entering; take profit at a pool, not at a feeling.',
    detect: 'Nearest untouched swing high or equal highs above for longs, the mirror for shorts.',
    read: 'A pause on the way to a pool is normal; nothing has changed while both draws are untouched.',
    invalidate: 'Not applicable; it sets targets.',
    caveat: 'Sometimes price does turn on the pullback. Closing early can save you, but it is not a plan unless it is at a draw.',
    sources: ['v01', 'v26', 'v32'],
  },

  /* ---------- momentum ---------- */
  {
    id: 'displacement', name: 'Displacement (three tests)', category: 'momentum', auto: 'yes', weight: 2,
    summary: 'A strong move passes three tests: bodies two to three times the last ten, closes near the extreme, and follow-through over two or three candles that is not taken back.',
    detect: 'Size, then body position (small wicks against the move), then follow-through.',
    read: 'Shows force. Right after a sweep it is the force that makes a structure shift; it often leaves a fair value gap.',
    invalidate: 'Price coming straight back over the move.',
    caveat: 'Force is not a promise; price often returns into the move later.',
    sources: ['v38', 'v09'],
  },
  {
    id: 'big-candle-trap', name: 'A big candle is not displacement', category: 'momentum', auto: 'yes', weight: 1,
    summary: 'One huge candle with a long wick against it and no follow-through fails two of the three displacement tests.',
    detect: 'Largest body in the window, closes far from its extreme, next candle goes straight back into it.',
    read: 'Do not chase it. Wait for the close, check the wick, see whether the next candles follow.',
    invalidate: 'Two or three follow-through candles in the same direction.',
    caveat: 'Sometimes a single big candle does start a move; you only know after the next candles print.',
    sources: ['v09', 'v15'],
  },
  {
    id: 'volume-fade', name: 'New high on fading volume', category: 'momentum', auto: 'yes', weight: 1,
    summary: 'A higher swing high made on clearly lower volume than the previous swing high shows weaker participation.',
    detect: 'Compare average volume into the latest swing high with the volume into the previous one.',
    read: 'Context, a warning sign. Healthy advances show price and volume rising together.',
    invalidate: 'Volume expanding on the next push.',
    caveat: 'Price can keep drifting higher on light volume.',
    sources: ['v17'],
  },
  {
    id: 'momentum-divergence', name: 'Price up, momentum down', category: 'momentum', auto: 'yes', weight: 2,
    summary: 'Price makes a higher high while momentum (RSI) makes a lower high. Do not chase the high.',
    detect: 'Compare RSI at the last two swing highs (bearish) or lows (bullish).',
    read: 'Only acts after price breaks and closes below the last higher low, then fails on the retest from underneath.',
    invalidate: 'A close back above the broken low.',
    caveat: 'Divergence can persist through several highs before anything happens.',
    sources: ['v28'],
  },
  {
    id: 'candle-delta', name: 'Green candle, selling inside', category: 'momentum', auto: 'partial', weight: 1,
    summary: 'A big green candle at support can hide net selling. Buy only when volume delta (buy minus sell volume) agrees with the candle.',
    detect: 'True delta needs tick data. Daily proxy: where the close sits in the range, times volume, compared with recent candles.',
    read: 'Shrinking buying on each up candle, then a green candle with negative delta, often fails.',
    invalidate: 'Not applicable; it is a filter.',
    caveat: 'The daily proxy is rough; real delta needs intraday order flow.',
    sources: ['v06'],
  },

  /* ---------- zones ---------- */
  {
    id: 'order-block', name: 'Order block', category: 'zones', auto: 'yes', weight: 2,
    summary: 'The last down-close candle (or run of them) before the move up that broke structure; the mirror for bearish.',
    detect: 'Find the move first, then step back to the last opposite candle. Draw it wick to wick. It counts once a candle closes beyond its far side.',
    read: 'When price returns, look for the same reaction. Holds while candles close inside or above it.',
    invalidate: 'A candle closing below its low (bullish block).',
    caveat: 'Mark the last candle before the move, not the loudest one. Even the right block can fail.',
    sources: ['v18', 'v20', 'v26', 'v02'],
  },
  {
    id: 'breaker-block', name: 'Breaker block', category: 'zones', auto: 'yes', weight: 2,
    summary: 'High, low, higher high, then a close below the low: the last down-close candle in that low becomes a bearish breaker.',
    detect: 'Check the four steps in order, comparing the highs by their wicks.',
    read: 'Marks where to look when price comes back. Its story has a sweep inside it (the old high was taken).',
    invalidate: 'A close above the top of the breaker.',
    caveat: 'Not every broken block is a breaker. Without the higher high it is a mitigation block or just a broken block.',
    sources: ['v21', 'v13', 'v24'],
  },
  {
    id: 'mitigation-block', name: 'Mitigation block', category: 'zones', auto: 'yes', weight: 1,
    summary: 'Like a breaker, but the rally stops short with a lower high before the low breaks.',
    detect: 'High, low, lower high (wick stays below the old high), close below the low.',
    read: 'Read the return the same way as a breaker, with one less piece of evidence (no sweep).',
    invalidate: 'A close above its top.',
    caveat: 'When the two highs are nearly equal, traders disagree on the name.',
    sources: ['v30', 'v24'],
  },
  {
    id: 'fair-value-gap', name: 'Fair value gap', category: 'zones', auto: 'yes', weight: 1,
    summary: 'A fast move leaves a gap between the wick of the candle before and the wick of the candle after.',
    detect: 'Three candles: the first candle high is below the third candle low (bullish gap), or the mirror.',
    read: 'Price often comes back into the gap; with an order block under it, it is the entry area.',
    invalidate: 'A close through the far side of the gap.',
    caveat: 'Gaps fill often, but not always.',
    sources: ['v32', 'v38'],
  },
  {
    id: 'retest', name: 'Retest: held, failed or undecided', category: 'zones', auto: 'yes', weight: 2,
    summary: 'After a break, the first return to the level is the test. Closes back on the breakout side mean it held, a close through means it failed, closes on both sides mean undecided.',
    detect: 'Watch the closes at a broken level, order block or gap.',
    read: 'A held retest of an old ceiling as a floor confirms the break.',
    invalidate: 'A close back through the level.',
    caveat: 'A level that held once is not a promise for the next test.',
    sources: ['v39', 'v35', 'v03'],
  },
  {
    id: 'premium-discount', name: 'Premium and discount', category: 'zones', auto: 'yes', weight: 1,
    summary: 'Below the middle of the last swing range is discount (better for buying); above it is premium.',
    detect: 'Take the last swing high and low; the 50% line splits premium from discount.',
    read: 'Buy setups carry more weight in discount within an uptrend, sell setups in premium within a downtrend.',
    invalidate: 'Not applicable; it is a location filter.',
    caveat: 'Strong trends can stay in premium for a long time.',
    sources: ['v32', 'v24'],
  },

  /* ---------- patterns ---------- */
  {
    id: 'double-top', name: 'Double top: never buy the second top', category: 'patterns', auto: 'yes', weight: 2,
    summary: 'Price hits the same high twice. The entry is not at the top: wait for a close below the neckline, then a failed retest from underneath.',
    detect: 'Two swing highs within about 1.5% of each other, the swing low between them as the neckline.',
    read: 'Bearish once the neckline breaks on a close and the retest is defended by sellers.',
    invalidate: 'A close back above the neckline after the break.',
    caveat: 'Two equal highs are also a liquidity pool; they can be swept and broken.',
    sources: ['v19', 'v27'],
  },
  {
    id: 'double-bottom', name: 'Double bottom and its neckline', category: 'patterns', auto: 'yes', weight: 2,
    summary: 'Two similar lows with a neckline between; the pattern completes only on a close above the neckline.',
    detect: 'Two swing lows within about 1.5%; neckline is the high between them. Moving averages sitting at the neckline add weight.',
    read: 'Below the neckline it is still a bounce. A close above it, then a held retest, is the all-clear.',
    invalidate: 'A close below the lows (the line in the sand).',
    caveat: 'Bottoming is a process, not one day.',
    sources: ['v12'],
  },
  {
    id: 'trendline-fakeout', name: 'Trendline break fakeout', category: 'patterns', auto: 'no', weight: 1,
    summary: 'Price breaks under a trendline, shorts pile in, buyers slam it back above. Wait for a close back above and a retest from above.',
    detect: 'Needs drawn trendlines; kept for when users draw them.',
    read: 'A reclaim plus a defended retest from above is the long entry; stop below the retest low.',
    invalidate: 'A close back under the line.',
    caveat: 'Trendlines are subjective; two people draw different lines.',
    sources: ['v42'],
  },
  {
    id: 'bump-and-run', name: 'Bump and run bottom', category: 'patterns', auto: 'no', weight: 1,
    summary: 'A gradual decline speeds into a steep sell-off, then rebounds to the original slope line; a body close above that line is the buy.',
    detect: 'Extend the first descending line; watch for the first close above it and a pullback whose body stays outside.',
    read: 'Bullish reversal once the boundary is cleared on a close and the retest wick does not close back inside.',
    invalidate: 'A body close back inside the old channel.',
    caveat: 'Needs a drawn line; not checked automatically yet.',
    sources: ['v29'],
  },
  {
    id: 'breakout-is-a-question', name: 'A breakout is a question', category: 'patterns', auto: 'yes', weight: 2,
    summary: 'Step one is the close above the ceiling; step two is the pullback that holds the old ceiling as a floor. Until step two, it is not confirmed.',
    detect: 'Close above a prior high, then watch the first return to it.',
    read: 'Chasing right after a big up move is usually the expensive choice. Confirm with the retest and the backdrop.',
    invalidate: 'A close back below the old ceiling.',
    caveat: 'One green light is progress, not an all-clear.',
    sources: ['v03', 'v39'],
  },

  /* ---------- timeframes ---------- */
  {
    id: 'top-down', name: 'Top-down: where, which way, the turn', category: 'timeframes', auto: 'partial', weight: 3,
    summary: 'The big chart gives the levels and the range (where), the middle chart gives the flow (which way), the small chart shows the turn. Act when all three agree.',
    detect: 'On daily data the engine uses weekly candles as the bigger frame and daily as the working frame.',
    read: 'A small-chart signal against the bigger trend is a pullback; with it, it carries weight.',
    invalidate: 'A bigger-frame body close beyond its protected level.',
    caveat: 'There is no single right pair of time frames; the bigger one should be several times bigger and checked first.',
    sources: ['v10', 'v25', 'v37'],
  },
  {
    id: 'power-of-three', name: 'Power of three (accumulate, manipulate, distribute)', category: 'timeframes', auto: 'no', weight: 1,
    summary: 'A candle often builds a range, makes a false move past one side, then makes the real move the other way. A bullish day prints open, low, high, close.',
    detect: 'Needs the intraday path of a candle (session ranges). Kept for when intraday data is added.',
    read: 'An early drop below the open does not make the day bearish; it can be the low being made.',
    invalidate: 'Not applicable; it is a reading of shape.',
    caveat: 'Not every day prints all three steps, and you only know the shape when the candle closes.',
    sources: ['v05', 'v07'],
  },
  {
    id: 'weekly-shape', name: 'Which day makes the low of the week', category: 'timeframes', auto: 'no', weight: 1,
    summary: 'Classic expansion week: low early (Mon/Tue), high Thursday. Midweek reversal: up first, low Wednesday, high late Friday. Monday\'s range frames the week.',
    detect: 'Ask where the low was made (at a level, in discount, toward the draw), not which day.',
    read: 'Helps time entries within a week once the weekly bias is known.',
    invalidate: 'Not applicable.',
    caveat: 'News moves the low; check the calendar first.',
    sources: ['v41'],
  },

  /* ---------- risk and plan ---------- */
  {
    id: 'invalidation-first', name: 'Write the invalidation first', category: 'risk', auto: 'yes', weight: 1,
    summary: 'Before acting, write one line: this idea is wrong if a candle closes beyond this level on this time frame.',
    detect: 'The level must be one the idea depends on: the order block low, the swept low, the protected low.',
    read: 'Tells you when to stop believing the idea; do not move it when price gets close.',
    invalidate: 'Not applicable.',
    caveat: 'Invalidation does not make an idea right.',
    sources: ['v33', 'v32'],
  },
  {
    id: 'reward-to-risk', name: 'Target at least twice the stop', category: 'risk', auto: 'yes', weight: 1,
    summary: 'Only take a setup when the distance to the target is at least twice the distance to the invalidation.',
    detect: 'Reward = distance to the next liquidity pool; risk = distance to the invalidation close.',
    read: 'Tiny targets with big stops lose money even with a high win rate.',
    invalidate: 'Not applicable.',
    caveat: 'The ratio says nothing about the odds of reaching the target.',
    sources: ['v40', 'v26', 'v14'],
  },
  {
    id: 'regime-sizing', name: 'Size by fear; ramp up after a correction', category: 'risk', auto: 'partial', weight: 2,
    summary: 'When fear (VIX) is high, trade smaller; as it falls, scale back up. Do not go all in on the first bounce after a correction.',
    detect: 'Engine proxy: the index (SPY or QQQ) versus its 200-day average and recent drawdown. VIX is not loaded yet.',
    read: 'In a crash recovery the broad market matters more than single-stock technicals; in calm markets single-stock technicals matter more.',
    invalidate: 'The index closing below its line in the sand.',
    caveat: 'Bottoming is a process; it can take several tests.',
    sources: ['v12'],
  },
  {
    id: 'news-candle', name: 'Wait for the dust after a news candle', category: 'risk', auto: 'partial', weight: 1,
    summary: 'The first spike on news is where the last to know buy. Wait for the move to settle and for structure to form.',
    detect: 'Engine proxy: a gap or range several times the average on the latest candles.',
    read: 'Treat the news candle as a range to be retested, not as an entry.',
    invalidate: 'Not applicable.',
    caveat: 'Earnings and news dates are not loaded yet.',
    sources: ['v15', 'v03'],
  },
  {
    id: 'alerts-and-repaint', name: 'Set alerts before the level; check indicators live', category: 'risk', auto: 'no', weight: 1,
    summary: 'An alert at the level fires too late; set it before. Indicators that repaint look perfect in history; judge them on live candles.',
    detect: 'Product guidance for alerts and back-tests.',
    read: 'Only use signals that are fixed once a candle closes. Every rule in this library uses closed candles only.',
    invalidate: 'Not applicable.',
    caveat: 'None.',
    sources: ['v43', 'v34'],
  },

  /* ---------- context for later correlation ---------- */
  {
    id: 'macro-backdrop', name: 'Check the backdrop behind a breakout', category: 'context', auto: 'no', weight: 2,
    summary: 'Confirm index breakouts with a weaker dollar, regional banks keeping up with the S&P 500 and narrowing high-yield spreads.',
    detect: 'Needs DXY, KRE vs SPY and credit spread data.',
    read: 'One green light out of three is progress, not an all-clear.',
    invalidate: 'Not applicable.',
    caveat: 'Kept for the news and macro layer.',
    sources: ['v03'],
  },
  {
    id: 'rates-and-breadth', name: 'Rates, oil and breadth vs the equity rally', category: 'context', auto: 'no', weight: 1,
    summary: 'A rally with all sectors green is broad, but 10-year yields near a ceiling, rising oil and synchronized central bank hikes are a warning that financing conditions are not easing.',
    detect: 'Needs sector, rates, oil and central bank calendar data.',
    read: 'Earnings reactions show what the market is paying for: beats can still sell off on cautious guidance.',
    invalidate: 'Not applicable.',
    caveat: 'Kept for the news, earnings and macro layer.',
    sources: ['v08'],
  },
];

/**
 * The video library this version was learned from. Ids follow the alphabetical order of
 * the files in Charting.zip; `file` is the start of the file name after "FDownloader.Net_".
 * Two files were exact duplicates (v04 of v03, v31 of v30). One (v06) is in Hindi.
 * Seven are music-only and were read from their on-screen text.
 */
export const SOURCES = {
  v01: { file: 'AQM7PZeouoms', title: 'Why you took profit right before the real target (lesson 49)' },
  v02: { file: 'AQMFyet01mjD', title: 'Order block sell to take profit (no narration)' },
  v03: { file: 'AQMK7AcF0R17', title: 'QQQ breakout is a question: retest plus three background signals' },
  v04: { file: 'AQMK7AcF0R17', title: 'Duplicate of v03', duplicateOf: 'v03' },
  v05: { file: 'AQMVZTqrgRf6', title: 'Open, low, high, close: the order inside a candle (S2 lesson 17)' },
  v06: { file: 'AQN3XRBhy3O0', title: 'Volume delta inside a green candle (Hindi)', lang: 'hi' },
  v07: { file: 'AQN4U4C0pTCN', title: 'Power of three (S2 lesson 18)' },
  v08: { file: 'AQNAHyE_mb0x', title: 'Global Signal market brief, Dec 18 2026 (macro, not charting)' },
  v09: { file: 'AQNKB8fy73na', title: 'Why you chased the big candle (lesson 25)' },
  v10: { file: 'AQNMQ3awYT7h', title: 'Top-down, start to finish (S2 lesson 12)' },
  v11: { file: 'AQNOGIM2ZvpG', title: 'Market structure shift (lesson 26)' },
  v12: { file: 'AQNapL9qNiLm', title: 'Ramp up after a crash: sizing by VIX, QQQ double bottom' },
  v13: { file: 'AQNj1ww-5q7R', title: 'Why you called every broken block a breaker (lesson 37)' },
  v14: { file: 'AQNstRoCpVkL', title: 'What is pip value (no narration)' },
  v15: { file: 'AQO2N22Sj_xw', title: 'Why you trade the news candle (no narration)' },
  v16: { file: 'AQO2oi95jheC', title: 'Liquidity sweep vs breakout (lesson 22)' },
  v17: { file: 'AQO6Nk5-aDEf', title: 'New high on fading volume' },
  v18: { file: 'AQOE-pc_KfIL', title: 'An order block is the last candle before the move (no narration)' },
  v19: { file: 'AQOEhdVV5Xwb', title: 'Never buy the second top (episode 5)' },
  v20: { file: 'AQOR_wX7DDSz', title: 'Why you marked the wrong order block (lesson 33)' },
  v21: { file: 'AQOb0Bp4bGRQ', title: 'The breaker block (lesson 36)' },
  v22: { file: 'AQOh3lDtixsW', title: 'Swing lows that count (lesson 6)' },
  v23: { file: 'AQOhBqXHYQK_', title: 'MSS is the first sign the trend is done (no narration)' },
  v24: { file: 'AQOhKLATl4fe', title: 'Breaker vs mitigation block (lesson 39)' },
  v25: { file: 'AQOj236tnicq', title: 'Right on the small chart and still lost (lesson 19)' },
  v26: { file: 'AQOp8b7yzBr5', title: 'Order block buy with liquidity target' },
  v27: { file: 'AQOpozJXJ0Xf', title: 'Buy-side and sell-side liquidity (lesson 20)' },
  v28: { file: 'AQOw-UhdR5p6', title: 'Price up, momentum down (episode 7)' },
  v29: { file: 'AQP-Yhmn_QUG', title: 'Bump and run bottom' },
  v30: { file: 'AQP3vZ7JKbL7', title: 'The mitigation block (lesson 38)' },
  v31: { file: 'AQP3vZ7JKbL7', title: 'Duplicate of v30', duplicateOf: 'v30' },
  v32: { file: 'AQPHbdSSj3jm', title: 'One chart, 54 lessons (lesson 55)' },
  v33: { file: 'AQPIQWmHTpzD', title: 'Invalidation (lesson 44)' },
  v34: { file: 'AQPIV3IDBujK', title: 'Why your indicator repaints (no narration)' },
  v35: { file: 'AQPImUM4B7qo', title: 'Why you trusted the zone the second time (lesson 35)' },
  v36: { file: 'AQPSsDO4w_UK', title: 'Trend in steps: highs and lows (lesson 8)' },
  v37: { file: 'AQPU_J6XkUNR', title: 'Reading two time frames (lesson 18)' },
  v38: { file: 'AQPWR97JXRJa', title: 'Displacement (lesson 24)' },
  v39: { file: 'AQPgqMeBmZP5', title: 'The retest (lesson 34)' },
  v40: { file: 'AQPgyYKJ-exZ', title: 'Winning nine trades and still broke (episode 8)' },
  v41: { file: 'AQPjY-JydLGs', title: 'Which day makes the low of the week (S2 lesson 19)' },
  v42: { file: 'AQPjwZQofhE7', title: 'Your trend line is lying to you (episode 4)' },
  v43: { file: 'AQPqdOhoHzbj', title: 'Why your alert fires too late (no narration)' },
};

export const ruleById = Object.fromEntries(RULES.map(r => [r.id, r]));
