// The signal rules sorted for people: which rules belong together, in what order they are used,
// what each one does in everyday words, and which holding times it says something about.
//
// The owner's rules page (/admin/rules) shows this next to lessons.js (the technical text),
// and in src/lib/chart-rules library.js (the videos), settings.js (the numbers) and impact.js (how often each rule matters). A rule that is
// missing here shows up on that page under "Not sorted yet". It never changes a signal.

/**
 * @typedef {'day'|'short'|'medium'|'long'} Hold
 * @typedef {'stops'|'feeds'|'advice'|'points'|'info'|'off'} Job
 * @typedef {object} Entry
 * @property {string} id
 * @property {string} [name] only for rules that are not in library.js
 * @property {string} does what it does, in everyday words
 * @property {Job} job
 * @property {Hold[]} holds holding times it says most about
 * @property {string} [why] why those, when it is not all of them
 * @property {boolean} [health] also adds points to the health check
 */

/** What a rule does with what it finds. */
export const JOBS = {
  stops: 'Can stop a signal',
  feeds: 'Used by other rules',
  advice: 'Changes owner advice',
  points: 'Adds points',
  info: 'Shown only',
  off: 'Not used yet',
};

/** @type {Hold[]} */
const ALL = ['day', 'short', 'medium', 'long'];
const LAST_DAY = 'It only looks at the last day.';

/** @type {{ id: string, title: string, intro: string, groups: { title: string, step?: 'direction'|'price'|'moment'|'risk', rules: Entry[] }[] }[]} */
export const SECTIONS = [
  {
    id: 'signal', title: 'Buy signals and falling warnings',
    intro: 'These decide the signal on Charts and Portfolio, and the alert emails. They run in this order, and the first one that fails stops the signal. The rules are the same for every holding time. Only the charts they read change.',
    groups: [
      { title: 'Step 1: Which way is it going?', step: 'direction', rules: [
        { id: 'swing-points', job: 'feeds', holds: ALL, does: 'Finds the highs and lows where the price turned around. Almost every other rule builds on these.' },
        { id: 'trend-by-swings', job: 'stops', holds: ALL, health: true, does: 'Higher highs and higher lows mean it is going up. Lower highs and lower lows mean it is going down. Anything else has no direction.' },
        { id: 'protected-level', job: 'stops', holds: ALL, health: true, does: 'Every rise is built on a last low. If the price closes below it, the rise no longer counts. A fall works the other way around.' },
        { id: 'range-filter', job: 'stops', holds: ALL, does: 'No direction in the big picture means no signal, whatever the smaller charts say.' },
        { id: 'top-down', job: 'feeds', holds: ALL, health: true, does: 'Reads the big picture first, then the main view, then the close-up. If the main view disagrees, it is treated as a pause and does not stop the signal.' },
      ] },
      { title: 'Step 2: Is this a good price?', step: 'price', rules: [
        { id: 'order-block', job: 'feeds', holds: ALL, health: true, does: 'Marks the area a strong move started from. Buyers or sellers stepped in there before and may do so again.' },
        { id: 'fair-value-gap', job: 'feeds', holds: ALL, does: 'Marks an area the price jumped over. It often comes back to it.' },
        { id: 'zone-scope', job: 'info', holds: ALL, does: 'Says whether an area is at the edge of the recent range or inside it. It only changes the label in the technical detail.' },
        { id: 'pullback-needs-poi', job: 'stops', holds: ALL, does: 'The price must be in, or just have visited, one of the areas above. A dip on its own is not enough.' },
      ] },
      { title: 'Step 3: Is this the right moment?', step: 'moment', rules: [
        { id: 'break-of-structure', job: 'stops', holds: ALL, health: true, does: 'On the close-up chart, the price must have just closed past its last high (or last low, for a warning).' },
        { id: 'choch-vs-mss', job: 'stops', holds: ALL, health: true, does: 'The same check when the close-up chart was going the other way, so this is the first sign of a turn. Either kind lets the signal through.' },
      ] },
      { title: 'Step 4: Is it worth the risk?', step: 'risk', rules: [
        { id: 'invalidation-first', job: 'feeds', holds: ALL, does: 'Sets the price that proves the idea wrong. The distance to it is the risk.' },
        { id: 'liquidity-pools', job: 'feeds', holds: ALL, does: 'Finds old highs and lows the price has not returned to yet.' },
        { id: 'draw-on-liquidity', job: 'feeds', holds: ALL, does: 'Uses the nearest of those highs or lows as the price to aim for.' },
        { id: 'reward-to-risk', job: 'stops', holds: ALL, does: 'The possible gain must be at least twice the possible loss.' },
        { id: 'level-strength', job: 'feeds', holds: ALL, does: 'Gives each price where it often turned a score from 0 to 5. Strong ones count as a wall.' },
        { id: 'room-to-next-level', job: 'stops', holds: ALL, does: 'There must be enough room before the next strong level in the big picture.' },
      ] },
    ],
  },
  {
    id: 'owner', title: 'Advice for people who own the stock',
    intro: 'Owners get advice based on the same signal, worked out by these rules. A warning never says to sell, because in our test selling on the signals did worse than holding.',
    groups: [
      { title: 'What owners are told', rules: [
        { id: 'owner-warning', name: 'Warn when the trend breaks', job: 'advice', holds: ALL, does: 'Shows a warning when a falling signal appears, or when the price falls below the price to watch.' },
        { id: 'owner-falling', name: 'Falling over the last few days, weeks or months', job: 'advice', holds: ALL, does: 'When the big picture is going down but there is no new falling signal, it says not to buy more yet.' },
        { id: 'owner-watch-price', name: 'The price to watch', job: 'feeds', holds: ALL, does: 'In a rise, the last low it was built on. Otherwise, the lower of the last two lows. Both come from the big picture chart.' },
        { id: 'below-price', name: 'What to do if the price falls', job: 'advice', holds: ALL, does: 'Says what to do below each price on the card. Below the get-out price: sell only shares bought now. Below the price to watch: stop buying, and sell a part only if a bigger fall would hurt. In our test, selling there limited losses but did not earn more.' },
        { id: 'owner-take-profit', name: 'Take some profit near a ceiling', job: 'advice', holds: ALL, does: 'Suggests selling a part when a rising price is within one typical move of a strong level above, and the owner is ahead by at least that much.' },
        { id: 'owner-add', name: 'Hold, or add more', job: 'advice', holds: ALL, does: 'Shown when a buy signal appears for a stock they already own.' },
        { id: 'buy-parts', name: 'Buy in parts', job: 'advice', holds: ['medium', 'long'], why: 'The parts are a month apart.', does: 'Offered to anyone, owner or not, when a stock is going up overall: a third now, the rest a month apart, or sooner after a 10% fall. In our test it made a bad start hurt less, but earned slightly less on average.' },
        { id: 'owner-one-stock', name: 'Too much in one stock', job: 'advice', holds: ALL, does: 'Warns when one company is a large share of the stocks entered. Funds are left out.' },
      ] },
    ],
  },
  {
    id: 'health', title: 'Health check: looking strong, mixed or weak',
    intro: 'Each rule adds points for good signs or takes them away for warning signs. This only changes the health card on Charts. It does not change signals or emails. It reads the main view and the big picture chart of the holding time someone picked, so the answer can differ between holding times. Rules from the first section marked "also in the health check" count here too.',
    groups: [
      { title: 'Adding it up', rules: [
        { id: 'health-score', name: 'Points for strong or weak', job: 'feeds', holds: ALL, does: 'Adds up the points of every rule in the health check and turns the total into strong, mixed or weak.' },
      ] },
      { title: 'After the price breaks a level', rules: [
        { id: 'retest', job: 'points', holds: ALL, does: 'After the price passes an old level, checks whether that level holds when the price comes back to it.' },
        { id: 'breakout-is-a-question', job: 'info', holds: ALL, does: 'Says that a new break has not been tested yet.' },
        { id: 'premium-discount', job: 'points', holds: ALL, does: 'A good sign when a rising stock is in the cheaper half of its latest move. A warning when a falling one is in the pricier half.' },
      ] },
      { title: 'Strength of buying and selling', rules: [
        { id: 'liquidity-sweep', job: 'points', holds: ALL, does: 'The price pokes past an old high or low and comes straight back. That can be the start of a turn.' },
        { id: 'displacement', job: 'points', holds: ALL, does: 'A much bigger move than usual that keeps going afterwards.' },
        { id: 'big-candle-trap', job: 'points', holds: ALL, does: 'A big move that was quickly taken back. It counts against the direction of the move.' },
        { id: 'candle-delta', job: 'points', holds: ALL, does: 'Checks whether the last rise ended strong with lots of trading, or faded before the end. The strong half needs daily or weekly prices, so it counts only when holding for a month or more.' },
        { id: 'volume-fade', job: 'points', holds: ['medium', 'long'], why: 'It compares trading volume, which is uneven within a day, so it is left out for shorter holding times.', does: 'A new high with clearly less trading than the last high is a warning sign.' },
        { id: 'momentum-divergence', job: 'points', holds: ALL, does: 'The price makes a new high or low, but with less strength behind it than the last one.' },
      ] },
      { title: 'Price areas and shapes', rules: [
        { id: 'breaker-block', job: 'points', holds: ALL, does: 'An area that used to hold the price and then gave way after a new high (or low). It often works the other way afterwards.' },
        { id: 'mitigation-block', job: 'points', holds: ALL, does: 'The same, but without the new high (or low) first, so it is weaker evidence.' },
        { id: 'double-top', job: 'info', holds: ALL, does: 'Stopped at the same high twice. Shown in the technical detail, but it adds no points: in our test on past prices it did not predict what came next.' },
        { id: 'double-bottom', job: 'info', holds: ALL, does: 'Bounced off the same low twice. Shown in the technical detail, but it adds no points: in our test, stocks did slightly worse than others after it.' },
      ] },
      { title: 'The overall market', rules: [
        { id: 'regime-sizing', job: 'points', holds: ALL, does: 'A good sign when the 500 largest US companies are above their long-term average. A warning when they are below it or well off their high.' },
      ] },
    ],
  },
  {
    id: 'info', title: 'Shown for information',
    intro: 'Members can see these on Charts, but they do not change signals, advice or the health check.',
    groups: [
      { title: 'Market and stock notes', rules: [
        { id: 'index-timing', job: 'info', holds: ['short', 'medium'], why: 'It uses a 21-day average.', does: 'Says whether big technology stocks are above their recent average. Part of the "market is healthy" line.' },
        { id: 'news-candle', job: 'info', holds: ['day', 'short'], why: LAST_DAY, does: 'Notes a sudden, very large move and suggests waiting for it to settle.' },
        { id: 'chart-shapes', name: 'Shapes drawn on the chart', job: 'info', holds: ALL, does: 'Draws one well-known shape when there is a clear one: a range, a triangle, head and shoulders, a cup with a handle, or two or three equal highs or lows. It explains the chart. In our test, no shape told us how a stock would do next.' },
        { id: 'price-levels', name: 'Where buyers and sellers stepped in', job: 'info', holds: ALL, does: 'Draws the nearest price below where the stock turned up at least twice, and the nearest above where it turned down. It explains the chart. In our test, such a price held no more often than any other price.' },
        { id: 'structure-clarity', job: 'info', holds: ALL, does: 'Checks how often breaks hold on each chart, to suggest the holding time that suits a stock.' },
      ] },
    ],
  },
  {
    id: 'off', title: 'Learned from the videos, not used yet',
    intro: 'These do nothing in the app today. Most need data we do not have. The holding times are where they would fit.',
    groups: [
      { title: 'Needs lines drawn on the chart', rules: [
        { id: 'trendline-fakeout', job: 'off', holds: ['short', 'medium'], does: 'The price drops below a rising line, then climbs right back above it.' },
        { id: 'bump-and-run', job: 'off', holds: ['medium'], does: 'A slow fall turns into a steep one, then the price climbs back over the original line.' },
      ] },
      { title: 'Needs prices within the day or trade-by-trade data', rules: [
        { id: 'power-of-three', job: 'off', holds: ['day'], does: 'A day often starts quiet, makes a false move, then makes the real one.' },
        { id: 'weekly-shape', job: 'off', holds: ['short'], does: 'Looks at which weekday usually makes the low of the week.' },
        { id: 'absorption', job: 'off', holds: ['day'], does: 'Heavy selling that fails to push the price down, because someone is buying it all.' },
        { id: 'stacked-imbalance', job: 'off', holds: ['day'], does: 'Several prices in a row where buyers far outnumber sellers, or the other way around.' },
        { id: 'point-of-control', job: 'off', holds: ['day'], does: 'The price where most of the trading happened.' },
      ] },
      { title: 'Needs economic data', rules: [
        { id: 'macro-backdrop', job: 'off', holds: ['medium', 'long'], does: 'Checks the dollar, regional banks and company borrowing costs behind a market rise.' },
        { id: 'rates-and-breadth', job: 'off', holds: ['medium', 'long'], does: 'Checks interest rates, oil and how many industries are rising together.' },
      ] },
      { title: 'Advice about using alerts', rules: [
        { id: 'alerts-and-repaint', job: 'off', holds: ALL, does: 'Set alerts a little before a level, and only trust signals that cannot change afterwards.' },
      ] },
    ],
  },
];
