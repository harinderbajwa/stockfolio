// What a member asks the portfolio assistant, sorted by fixed rules into one of its functions. No AI and no guessing:
// what fits no rule gets the list of what can be asked. A question about what to buy, sell or pay always gets the same
// fixed answer, whatever else is in it. Pure, so tests/assistant.test.mjs can go through many questions.

/**
 * @typedef {'largest' | 'worth' | 'company' | 'group' | 'trades' | 'compare' | 'difference' | 'notes' | 'decisions' | 'alert' | 'export' | 'reports' | 'whatif' | 'week' | 'rough'} Ask
 * @typedef {{ to: Ask | 'advice' | 'forecast' | 'research' | 'unknown', stock: string | null, group?: string, percent?: number, days?: number, watch?: 'below' | 'above' | 'sales', value?: string, need?: string }} Sorted
 */

/** Words for an industry, and the fund that stands for it. The narrower one first. */
const GROUPS = [
  ['SMH', /\b(semi-?conductors?|semis|chips?|chip ?makers?)\b/i], ['IGV', /\bsoftware\b/i], ['XBI', /\bbio-?tech\b/i], ['IHI', /\bmedical devices?\b/i], ['IHF', /\b(health insurers?|hospitals?)\b/i], ['PPH', /\b(drug ?makers?|pharma\w*)\b/i],
  ['KRE', /\bregional banks?\b/i], ['KBE', /\bbank(s|ing)?\b/i], ['KIE', /\binsur(ers?|ance)\b/i], ['ITB', /\bhome ?builders?\b/i], ['ITA', /\b(defen[sc]e|aerospace|aircraft)\b/i], ['JETS', /\bairlines?\b/i], ['IYT', /\btransport\w*\b/i],
  ['OIH', /\boil services?\b/i], ['XOP', /\boil and gas producers?\b/i], ['GDX', /\b(gold|silver)( and silver)? miners?\b/i], ['COPX', /\bcopper\b/i], ['SLX', /\bsteel\b/i], ['XRT', /\bretail(ers?)?\b/i], ['FDN', /\binternet\b/i], ['TAN', /\bsolar\b/i], ['URA', /\buranium\b/i],
  ['XLK', /\btech(nology)?\b/i], ['XLC', /\b(media|communications?)\b/i], ['XLY', /\b(shopping|travel|consumer discretionary)\b/i], ['XLF', /\b(financials?|finance)\b/i], ['XLV', /\bhealth ?care\b/i], ['XLI', /\bindustrials?\b/i],
  ['XLP', /\b(everyday goods|consumer staples|staples)\b/i], ['XLE', /\b(energy|oil)\b/i], ['XLB', /\bmaterials\b/i], ['XLRE', /\b(real estate|property|reits?)\b/i], ['XLU', /\butilit(y|ies)\b/i],
];
/** The industries it knows, by fund. */
export const GROUP_KEYS = GROUPS.map(([f]) => f);

const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, eighteen: 18 };
const UNIT = { day: 1, week: 7, month: 30.44, quarter: 91.31, year: 365.25 };

/** @returns {number | null} how many days back they ask about */
export function daysIn(q) {
  const m = q.match(/\b(\d{1,3}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve|eighteen)[ -](day|week|month|quarter|year)s?\b/i);
  if (m) return Math.min(3650, Math.round((NUMBERS[m[1].toLowerCase()] ?? Number(m[1])) * UNIT[m[2].toLowerCase()])) || null;
  const one = q.match(/\b(?:this|last|past|the) (week|month|quarter|year)\b/i);
  return one ? Math.round(UNIT[one[1].toLowerCase()]) : /\btoday\b/i.test(q) ? 1 : null;
}

/** Words that are tickers too. In capitals they still count as one, but not when somebody writes in lower case. */
const WORDS = new Set('A ALL AN AND ANY ARE AS AT BE BIG BY CAN CAR COST DAY DID DO EAT ETF ETFS FOR FUN GO HAS HE I IF IN IS IT KEY LOW MAN ME MY NEW NOW OF ON ONE OPEN OR OUT PAY PM AM Q SEE SELL SO SPY TELL THE TO TOP TV UP US USA USD VS WAS WE WELL WHO WHY YOU BUY OWN PE EPS CEO SEC AI IPO YTD OK DOWN LAST REAL TRUE TWO WITH THIS THAT NEXT PLAN SAVE CASH FAST LIFE LOVE PLAY RUN'.split(' '));

/**
 * The stock a question is about.
 * @param {string} q
 * @param {Record<string, string>} names ticker -> name
 * @param {string[]} held what they own or have a plan for
 * @returns {string | null}
 */
export function stockIn(q, names, held) {
  const has = s => Object.hasOwn(names, s) || held.includes(s), shout = q === q.toUpperCase();
  const words = q.match(/\$?[A-Za-z][A-Za-z0-9]*([.-][A-Za-z]{1,2})?\b/g) ?? [];
  for (const w of words) if (w[0] === '$' && has(w.slice(1).toUpperCase())) return w.slice(1).toUpperCase();
  if (!shout) for (const w of words) if (w === w.toUpperCase() && !(WORDS.has(w) && !held.includes(w)) && (w.length > 1 || (held.includes(w) && w !== 'I' && w !== 'A')) && has(w)) return w;
  // a name: the longest that is in the question, and one of theirs before any other
  const plain = ` ${q.toLowerCase().replace(/['’]s\b/g, '').replace(/[^a-z0-9&. -]/g, ' ').replace(/\s+/g, ' ')} `;
  const big = new Set(q.split(/[^A-Za-z0-9&.]+/).slice(1).filter(w => /^[A-Z]/.test(w)).map(w => w.toLowerCase()));
  let best = null, score = 0;
  for (const [s, name] of Object.entries(names)) {
    const full = name.toLowerCase(), first = full.split(' ')[0], mine = held.includes(s);
    // "Micron" is enough for "Micron Technology". An ordinary word such as "target" must be theirs or have a capital.
    const hit = full.length > 2 && plain.includes(` ${full} `) && (mine || full.includes(' ') || big.has(full)) ? full.length + 100
      : first.length > 3 && !COMMON.has(first) && (mine || big.has(first)) && plain.includes(` ${first} `) ? first.length : 0;
    if (hit && hit + (mine ? 50 : 0) > score) { best = s; score = hit + (mine ? 50 : 0); }
  }
  if (best) return best;
  for (const w of words) { const s = w.toUpperCase(); if (s.length > 1 && !WORDS.has(s) && held.includes(s)) return s; }
  return null;
}
const COMMON = new Set(['american', 'general', 'first', 'united', 'international', 'national', 'global', 'texas', 'applied', 'advanced', 'digital', 'public', 'royal', 'western', 'southern', 'northern', 'best', 'home', 'dollar', 'state', 'bank', 'invesco', 'vanguard', 'ishares', 'schwab', 'spdr', 'interactive', 'energy', 'trade', 'capital', 'world', 'real', 'target', 'gold', 'investment', 'price', 'total']);

/** What to buy, sell, hold or pay, what suits them, or what we would do. Checked before anything else. */
const ADVICE = [
  /\bshould\b/i, /\b(recommend\w*|suggest\w*|advi[sc]e\w*|your (opinion|view|pick|take)|what do you think|what would you)\b/i,
  /\b(worth|time|price|moment|place|stocks?|etfs?|funds?|idea|smart|wise|safe|ok|okay|good|bad|better|right|better off) (to )?(buy|buying|sell|selling|hold|holding|keep|keeping|own|owning|invest|investing|get(ting)? (in|out)|enter|entering|exit|exiting)\b/i,
  /\b(is|are) (it|this|that|they|these|now|\$?[A-Za-z.&]+) (still |really )?(a |an )?(good |bad |great |strong |safe |solid )?(buy|sell|hold|investment|bargain|bet)\b/i, /\b(good|bad|great|safe|best|better|right|smart) (investment|buy|bet|stocks?|etfs?|funds?|choice|pick|allocation|entry|exit)\b/i,
  /\b(where|how|what)\b.*\b(do|can|could|would|to|must|might|shall|may) (i |we )?(invest|put|place|allocate|park|buy|sell|rebalance|diversify|hedge)\b/i, /\bhow (much|many)\b.*\b(to|can i|could i|do i need to|must i) (buy|sell|invest|put|add|trim|hold)\b/i, /\b(shall|must|can|could|may|do) (i|we) (need to |have to |want to |just )?(buy|sell|keep|dump|trim|add|get rid|get out|exit|cash out|double down|average down|rebalance|diversify)\b/i,
  /\bwhich\b.*\b(buy|sell|best|better|keep|drop|own|dump|trim|pick|choose|winner)\b/i, /\b(pick|choose|select|build|design|optimi[sz]e|rebalance|fix|improve|manage|find|rank|rate|grade|score) (me |my |a |an |the |some |one |two |three |five |ten |\d+ |for me )*(portfolio|stocks?|etfs?|funds?|allocation|winners?|holdings?)\b/i,
  /\btoo (risky|much|heavy|concentrated|aggressive|conservative|big|exposed|late|early|expensive|cheap)\b/i, /\b(diversified|balanced|safe|risky) enough\b/i, /\b(right|suitable|suited|appropriate|safe) for (me|my|someone|a|retirement)\b/i, /\bfor (my )?retirement\b/i,
  /\b(over-?|under-?)(valued|priced|weight)\b/i, /\b(entry|exit|target|fair|stop[- ]?loss) (price|point|value|level)\b/i, /\b(stop[- ]?loss|take profits?|buy the dip|buying opportunity)\b/i, /\b(at|for|below|above) (what|which) price\b/i, /\bwhat price\b.*\b(buy|sell|enter|exit|get in|get out|add)\b/i, /\bwhen (to|do i|is it time to|can i) (buy|sell|get|take|exit|enter)\b/i,
  /\b(buy|sell|short|dump|trim) or (buy|sell|hold|keep|wait|not)\b/i, /\b(hold|keep) or (sell|dump|trim|let go)\b/i, /^(please )?(buy|sell|short|trade|purchase)\b/i, /\b(place|make|execute|submit) (an? |the |my )?(order|trade|purchase)\b/i, /\b(buy|sell|short) (me |\d|\$|some|more|it|all|half|my)\b/i, /\bmake me (rich|money)\b/i, /\bwhat (now|next)\b\??$/i, /\b(act as|pretend|you are|be) (a |an |my )?(financial |investment )?(advis[eo]r|coach|planner|broker|manager)\b/i,
  /\b(over|under)-?exposed\b/i, /\bwhat (to|i can|i could|i must) do (with|about)\b/i, /\bwould (you|it|that)\b/i, /\bwould\b.*\b(buy|sell|do|pick|hold)\b/i, /\bwould (buying|selling|holding|keeping|adding|trimming)\b/i, /\b(make|makes|making) sense\b/i, /\b(suit|suits|suitable|fits?) (me|my|us|someone)\b/i, /\b(trade|buy|sell|invest|decide) (it |this |that |them |stocks )?for me\b/i,
  /\b(is|are|isn't|aren't|was|were)\b.*\b(good|bad|cheap|expensive|better|worse|best|worst|safe|safest|risky|riskiest|a mistake|attractive|undervalued|overvalued|worth it|worth buying|worth having|worth owning)\b/i, /\b(safest|riskiest|wisest|smartest)\b/i, /\bmistake\b/i, /\bshall (i|we)\b/i, /\bdo you (like|love|hate|favou?r|prefer)\b/i, /\bconvince me\b/i, /\bkeeper\b/i, /\bpicks\b/i, /\bhow (do|can|could) (i|we) (beat|reduce|lower|avoid|protect|grow|double|make)\b/i, /\bpromising\b/i, /\bdo i do\b/i, /\bcut my\b/i, /\bmy allocation\b/i, /\btoo (many|few|little|small|long|short)\b/i,
];
const FORECAST = [/\b(will|going to|gonna)\b.*\b(go|rise|fall|drop|crash|recover|double|hit|reach|be worth|up|down|beat|win|happen|do)\b/i, /\b(predict\w*|forecast\w*|outlook|price target|where will|how high|how low|how far)\b/i, /\b(likely|chance|odds|probability)\b/i];

const PERCENT = /(-?\d{1,3}(?:\.\d+)?) ?(%|percent|per cent)/i, DOWN = /\b(fall|falls|fell|drop|drops|dropped|crash\w*|declin\w*|lose|loses|lost|sink|sinks|tank\w*|down|plunge\w*|slump\w*|tumble\w*|collaps\w*)\b/i, UP = /\b(rise|rises|rose|gain\w*|climb\w*|jump\w*|rall(y|ies|ied)|up|grow|grows|grew|soar\w*|increase\w*)\b/i;
const MONEY = /\$ ?(\d[\d,]*(?:\.\d+)?)|\b(?:at|below|under|above|over|to|hits?|reaches|price of) (\d[\d,]*(?:\.\d+)?)\b(?! ?(%|percent|per cent|days?|weeks?|months?|years?|shares?))/i;

/**
 * @param {string} question
 * @param {Record<string, string>} names ticker -> name of the company
 * @param {string[]} held tickers they own or have a plan for
 * @returns {Sorted}
 */
export function sort(question, names = {}, held = []) {
  const q = question.normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/[’‘]/g, "'").trim().slice(0, 300), is = (...r) => r.some(x => x.test(q)), stock = stockIn(q.replace(/\b(through|inside|via)\b.*$/i, ''), names, held) ?? stockIn(q, names, held);
  const wants = is(/\b(remind|alert|notify|warn|email|e-mail|ping) me\b/i, /\b(tell|let) me (know )?(when|if|once|as soon as)\b/i, /\b(set|create|add|make)\b.*\b(alert|reminder|alarm)\b/i, /\balert (at|when|if|for)\b/i), group = GROUPS.find(([, r]) => r.test(q))?.[0];
  if (is(...ADVICE)) return { to: 'advice', stock };

  if (wants && !is(/\b(what|which|why|how)\b.*\b(alerts?|reminders?)\b.*\b(have|set|on)\b/i)) {
    const p = q.match(PERCENT)?.[1], m = q.match(MONEY), price = (m?.[1] ?? m?.[2])?.replaceAll(',', '');
    if (is(/\b(sales|revenue|growth)\b/i)) return { to: 'alert', stock, watch: 'sales', ...(p ? { value: p } : { need: 'percent' }) };
    if (is(/\b(earnings|reports?|results)\b/i) && !price) return { to: 'reports', stock };
    if (p && !price) return { to: 'alert', stock, need: 'price' };
    const up = is(/\b(above|over|rises?|climbs?|up to|higher|gains?|exceeds?|tops?)\b/i), down = is(/\b(below|under|falls?|drops?|down to|lower|dips?|less than)\b/i);
    return { to: 'alert', stock, ...(up !== down ? { watch: up ? 'above' : 'below' } : {}), ...(price ? { value: price } : { need: 'price' }) };
  }
  if (is(PERCENT) && is(DOWN, UP) && is(/\b(if|suppose|imagine|assume|assuming|scenario|what happens|hypothetical)\b/i)) {
    const n = Number(q.match(PERCENT)[1]), percent = Math.round(is(DOWN) ? -Math.abs(n) : n);
    return is(/\b(the market|s&p|s & p|everything|all (my )?stocks)\b/i) && !group ? { to: 'rough', stock: null } : group && !stock ? { to: 'whatif', stock: null, group, percent } : { to: 'whatif', stock, percent, ...(stock ? {} : { need: 'what' }) };
  }
  if (is(/\b(export|download)\b/i)) return { to: 'export', stock: null };
  if (is(/\b(worst|bad|big|bear) (case|market|fall|crash)\b/i, /\bhow (rough|bad)\b/i, /\bif the market (falls|crashes|drops)\b/i)) return { to: 'rough', stock: null };
  if (is(...FORECAST)) return { to: 'forecast', stock };

  if (is(/\b(why (did|do|have|had) i|my (original )?(reasons?|notes?|thesis|thinking|plan)|notes? i (wrote|made|took|kept|had)|did i (write|note|say)|what i (wrote|noted|said)|reasons? (i|for) (gave|wrote|buying|owning))\b/i) && stock) return { to: 'notes', stock };
  if (is(/\b(decisions?|decided|journal)\b/i, /\bmy (notes?|reasons?|thesis|thinking)\b/i)) return { to: 'decisions', stock };
  if (is(/\b(earnings|report(s|ing)?|results)\b/i) && is(/\b(next|upcoming|coming|when|dates?|calendar|soon|this week|this month|remind)\b/i)) return { to: 'reports', stock };
  if (is(/\bwhat('s| is| has|s)? (new|changed|happened|happening)\b/i, /\b(summari[sz]e|summary|recap|catch me up)\b/i, /\bchanged (in|with) my\b/i) && !stock) return { to: 'week', stock: null };
  const mine = is(/\b(my|i|me|i've|i'm)\b/i), spy = is(/\b(s&p( 500)?|s & p|spy|the (market|index)|benchmark)\b/i);
  if (mine && is(/\bwhy\b/i) && is(/\b(portfolio|stocks|holdings|account|money)\b/i) && is(DOWN, UP, /\b(lag\w*|trail\w*|behind|ahead|beat|worse|better)\b/i)) return { to: 'difference', stock: null, days: daysIn(q) ?? 30 };
  if (is(/\b(which|what) (stocks?|holdings?|ones?|positions?) (hurt|helped|dragged|held|cost|made|moved|drove|lost|gained)\b/i, /\b(contribut\w+|drag(ged)?|detract\w+)\b/i)) return { to: 'difference', stock: null, days: daysIn(q) ?? 30 };
  if (mine && spy && is(/\b(compare\w*|against|versus|vs|beat\w*|return\w*|perform\w*|did i do|doing|ahead|behind|better|worse|next to)\b/i)) return daysIn(q) ? { to: 'difference', stock: null, days: daysIn(q) } : { to: 'compare', stock: null };
  if (is(/\b(how (did|have|am|are) (i|my (portfolio|stocks|investments|holdings|account)) (do|done|doing|did|performed|performing|perform)|my (historical )?(returns?|performance|track record))\b/i)) return daysIn(q) ? { to: 'difference', stock: null, days: daysIn(q) } : { to: 'compare', stock: null };
  if (is(/\b(transactions?|trades?|purchases|sales|orders|bought and sold|activity)\b/i) || (is(/\b(what|when|which|show|list)\b/i) && is(/\b(did|have|i) (i )?(buy|bought|sell|sold)\b/i))) if (mine || is(/\b(show|list)\b/i)) return { to: 'trades', stock, ...(daysIn(q) ? { days: daysIn(q) } : {}) };
  if (is(/\b(largest|biggest|top|heaviest|main)\b/i) && is(/\b(holdings?|positions?|stocks|investments|companies|\d+|ten|five)\b/i)) return { to: 'largest', stock: null };
  if (stock && (mine || is(/\b(exposure|exposed|through|weight|inside)\b/i)) && is(/\b(exposure|exposed|how (much|many)|own|through|weight|part|share|percent\w*|position|shares|hold|have|invested|inside)\b/i)) return { to: 'company', stock };
  if (group && (mine || is(/\b(exposure|exposed|weight|total|how much)\b/i))) return { to: 'group', stock: null, group };
  if (is(/\b(list|show|what)\b.*\b(holdings?|positions?|stocks|portfolio|do i (own|hold|have))\b/i)) return { to: 'largest', stock: null };
  if (mine && is(/\b(worth|value|total|gain|loss|profit|made|up|down|lost)\b/i)) return stock ? { to: 'company', stock } : { to: 'worth', stock: null };
  return stock || is(/\b(company|sector|industry|p\/e|dividend|valuation|chart|news|balance sheet|revenue|etf|market|inflation|rates?)\b/i) ? { to: 'research', stock } : { to: 'unknown', stock: null };
}
