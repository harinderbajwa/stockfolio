// Plain words for the company rating (data-service/rating). The rating compares a company's own reports with those of
// similar companies. It never changes the trade signal, and nothing here may say that it predicts the price:
// COMPANY_TEST holds what was shown, and returns were not among it.

/** Past ratings from June 2012 to June 2024, companies that failed included. Measure again when the model changes (`python3 -m rating.outcomes`). */
export const COMPANY_TEST = { model: '0.1', from: 2012, to: 2024, failedA: [2.1, 1.9], failedE: [11.0, 15.6], within: 87 };

export const LETTERS = ['E', 'D', 'C', 'B', 'A'];
export const LETTER_WORDS = {
  A: { title: 'Very strong company', tone: 'up' }, B: { title: 'Strong company', tone: 'up' }, C: { title: 'About average company', tone: '' },
  D: { title: 'Weak company', tone: 'down' }, E: { title: 'Very weak company', tone: 'down' },
};
const OLD = 45, TOO_OLD = 120; // days since the rating was made

// factor -> [name, what it asks, words for a high, middle and low place]
export const FACTORS = {
  Valuation: ['Price tag', 'What you pay for its profit and sales', 'cheaper than most', 'about average', 'more expensive than most'],
  Growth: ['Growth', 'How fast its sales and profit grow', 'faster than most', 'about average', 'slower than most'],
  Profitability: ['Profit', 'How much it earns from what it sells and owns', 'better than most', 'about average', 'worse than most'],
  Strength: ['Financial strength', 'How well it can carry its debts and bills', 'stronger than most', 'about average', 'weaker than most'],
  Quality: ['Earnings quality', 'How steady its profit is, and how much of it is cash', 'better than most', 'about average', 'worse than most'],
};
export const factorWord = (name, score) => score == null ? 'not enough figures' : FACTORS[name][score >= 65 ? 2 : score > 35 ? 3 : 4];

const percent = v => `${(v * 100).toFixed(Math.abs(v) < 0.0995 ? 1 : 0)}%`;
const times = v => `${v.toFixed(1)} times`;
const ofAssets = v => `${percent(v)} of all it owns`;
// ratio -> [plain name, how to write its value]
export const RATIOS = {
  'earnings / price': ['Profit for each dollar of its price'], 'free cash flow / price': ['Spare cash for each dollar of its price'],
  'EBITDA / enterprise value': ['Profit before interest and wear, against its price and debt'], 'sales / enterprise value': ['Sales against its price and debt'],
  'sales growth, 1 year': ['Sales growth over a year', percent], 'sales growth a year, 3 years': ['Sales growth a year, over three years', percent],
  'operating profit growth, 1 year, to assets': ['Extra operating profit in a year', ofAssets], 'earnings per share growth, 3 years, to assets': ['Extra profit per share in three years', ofAssets],
  'return on invested capital': ['Return on the money put into the business', percent], 'operating margin': ['Operating profit from each dollar of sales', percent],
  'gross profit / assets': ['Sales minus their direct costs', ofAssets], 'return on assets': ['Profit', ofAssets],
  'debt / assets': ['Debt', ofAssets], 'interest coverage': ['Operating profit against interest', v => v < 0 ? 'no operating profit' : v >= 50 ? '50 times or more' : times(v)],
  'net debt / EBITDA': ['Debt minus cash, against yearly profit before interest and wear', v => v < 0 ? 'more cash than debt' : v >= 15 ? '15 times or more' : times(v)],
  'current ratio': ['Short-term assets against short-term bills', times], 'cash flow / debt': ['Yearly cash earned against debt', percent],
  'profit not backed by cash, to assets': ['Profit that is not cash yet', v => v <= 0 ? 'none, cash is higher than profit' : ofAssets(v)],
  'swing in operating margin': ['How much its margin jumps from year to year', v => `${(v * 100).toFixed(1)} points`],
  'new shares issued, 1 year': ['Change in the number of shares over a year', percent], 'free cash flow / profit': ['Spare cash for each dollar of profit', v => v < 0 ? 'none, it spent more than it took in' : `$${v.toFixed(2)}`],
};
const WHY_NONE = {
  'not reported': 'the company does not report it', 'not extracted': 'we could not read it', 'insufficient history': 'too few years', 'ratio has no meaning': 'has no meaning for this company right now',
  'not applicable: no debt': 'it has no debt', 'reported on another basis': 'reported in a way that cannot be compared', 'lending business mixed in': 'mixed with its lending business', 'held for checking': 'looks odd, so we left it out',
};
export const whyNone = w => WHY_NONE[w] ?? 'not available';

const INDUSTRIES = {
  Agric: 'farming', Food: 'food', Soda: 'soft drinks', Beer: 'beer and drinks', Smoke: 'tobacco', Toys: 'toys and recreation', Fun: 'entertainment', Books: 'publishing', Hshld: 'household goods', Clths: 'clothing',
  Hlth: 'health care services', MedEq: 'medical equipment', Drugs: 'drug', Chems: 'chemicals', Rubbr: 'rubber and plastics', Txtls: 'textiles', BldMt: 'building materials', Cnstr: 'construction', Steel: 'steel',
  FabPr: 'metal products', Mach: 'machinery', ElcEq: 'electrical equipment', Autos: 'car and truck', Aero: 'aircraft', Ships: 'ship and rail equipment', Guns: 'defense', Gold: 'gold and silver', Mines: 'mining', Coal: 'coal',
  Oil: 'oil and gas', Util: 'utility', Telcm: 'telecom', PerSv: 'personal services', BusSv: 'business services', Hardw: 'computer hardware', Softw: 'software and internet', Chips: 'chip and electronics', LabEq: 'measuring equipment',
  Paper: 'paper and office supplies', Boxes: 'packaging', Trans: 'transport', Whlsl: 'wholesale', Rtail: 'retail', Meals: 'restaurant and hotel', RlEst: 'real estate', Fin: 'finance', Insur: 'insurance', Banks: 'banking',
};
const SECTORS = { NoDur: 'everyday goods', Durbl: 'cars and lasting goods', Manuf: 'manufacturing', Enrgy: 'energy', Chems: 'chemicals', BusEq: 'technology', Telcm: 'telecom', Utils: 'utility', Shops: 'shops and services', Hlth: 'health', Money: 'finance' };
/** "Chips, larger half" becomes "larger chip and electronics companies". */
export function groupWords(group) {
  if (group.startsWith('All ')) return 'all companies we compare';
  const [, code, sector, half] = group.match(/^(\w+)( sector)?(?:, (larger|smaller) half)?$/) ?? [];
  const name = (sector ? SECTORS : INDUSTRIES)[code];
  return `${half ? `${half} ` : ''}${name ? `${name} companies` : 'companies that fit no other group'}`;
}

const REASONS = {
  'negative equity': 'it owes more than it owns', 'interest not covered': 'its profit hardly covers its interest', 'cash for under a year': 'at its present pace, its cash lasts less than a year',
  'bills above short-term assets': 'the bills due soon are larger than what it can quickly pay with', 'debt over 6 times EBITDA': 'its debt is large next to its profit',
};
const WARNINGS = {
  MARGINS_FALLING_FASTER: 'Its profit margin is shrinking, and faster than last quarter.',
  ONE_QUARTER_DOMINATES: 'More than half of the year’s sales came from one quarter.',
  PROFIT_FAR_ABOVE_PAST: 'It earns far more on its sales than in past years. That may not last.',
  NEWLY_PROFITABLE: 'Its business only recently became profitable, before interest and taxes.',
  CHEAP_ONLY_ON_TODAYS_MARGIN: 'It looks cheap only because profit is unusually high right now.',
  CHEAP_ONLY_IF_SALES_LAST: 'It looks cheap only if sales stay as high as they are now.',
  SHORT_HISTORY: 'It has reported for only a few years, so there is less to go by.',
  LETTER_FRAGILE: 'The letter depends a lot on how it is worked out. Other fair ways gave a letter two or more steps away.',
};
const list = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`;

/** What to know next to the letter, most pressing first. These never change the letter. */
export function companyWarnings(r) {
  const found = [];
  if (r.balance_sheet) { const [level, ...why] = r.balance_sheet; found.push(`${level === 'High' ? 'Its finances are under strain' : 'Keep an eye on its finances'}: ${list(why.map(w => REASONS[w] ?? w))}.`); }
  if (r.range) found.push(r.range[0] === r.range[1] ? 'The letter is provisional, because some figures are missing.' : `The letter is provisional, because some figures are missing. It could be anything from ${r.range[0]} to ${r.range[1]}.`);
  for (const [k, text] of Object.entries(WARNINGS)) if (r.warnings.includes(k)) found.push(text);
  const drop = r.normal_margins ? LETTERS.indexOf(r.letter) - LETTERS.indexOf(r.normal_margins) : 0;
  if (drop > 0) found.push(`If it earned its usual share of sales again, the letter would be ${r.normal_margins}.`);
  return found;
}

/**
 * Banks, insurers and property trusts, 2013 to 2024, failed ones included: how much more the top group earned than the bottom one, in
 * cents a year for each $100 it owns, one and three years later. Lowest and highest of the two halves. Rules: data-service/rating/groups.py.
 */
export const GROUPS_TEST = { from: 2013, to: 2024, more: { bank: [20, 32], reit: [203, 348], insurer: [295, 457] } };
const KINDS = { bank: ['a bank', 'banks'], reit: ['a real estate trust', 'real estate trusts'], insurer: ['an insurer', 'insurers'] };
/** The parts of an insurer; the others use FACTORS. */
const PARTS = {
  'return on equity': 'Profit on the owners’ money', 'return on assets': 'Profit on all it owns', 'equity / assets': 'Its cushion against losses', 'growth of equity': 'Growth of the owners’ money',
};
const partWord = p => p == null ? 'not enough figures' : p >= 65 ? 'better than most' : p > 35 ? 'about average' : 'worse than most';
/** [name, place, word] of each part of a bank, insurer or trust. */
export const groupParts = r => Object.entries(r.parts).map(([k, p]) => PARTS[k] ? [PARTS[k], p, partWord(p)] : [FACTORS[k][0], p, factorWord(k, p)]);
export function groupProof(r) {
  const T = GROUPS_TEST, [low, high] = T.more[r.kind], [one, many] = KINDS[r.kind], money = c => c < 100 ? `${c} cents` : `$${(c / 100).toFixed(2)}`;
  return [`We sorted past ${many} the same way for ${T.from} to ${T.to}, with only the reports known at the time. One and three years later, the top group earned about ${money(low)} to ${money(high)} a year more than the bottom group for each $100 it owned.`,
    `It does not say how safe ${one} is, because too few failed in those years to check. It has not been shown to say anything about the share price either.`];
}

const NOT_RATED = {
  bank: 'We can’t compare it with other banks yet. That needs its figures of two years.',
  reit: 'We can’t compare it with other real estate trusts yet. That needs its figures of two years.',
  insurer: 'We can’t compare it with other insurers yet. That needs its figures of two years.',
  otherfin: 'The SEC lists it among finance companies, such as lenders and brokers. We do not rate that group yet, because it needs a method of its own.',
  earlybio: 'We do not rate young drug developers. Without products to sell, their reports say little about their future.',
};

/**
 * What to show for a company.
 * @param {any} r the answer of /api/company, null when we do not follow the stock
 * @param {string} today YYYY-MM-DD
 * @returns {{ letter: string | null, group?: string, title: string, tone: string, text: string, old: string | null }}
 */
export function readCompany(r, today) {
  const none = text => ({ letter: null, title: 'No letter', tone: '', text, old: null });
  if (!r) return none('We only rate US companies worth about $300 million or more that file yearly and quarterly reports with the SEC.');
  const age = Math.round((Date.parse(today) - Date.parse(r.asOf)) / 864e5), stale = age > OLD ? 'This rating is a while old. A newer report may have come out since.' : null;
  if (r.group && age <= TOO_OLD) {
    const [one, many] = KINDS[r.kind];
    return {
      letter: null, group: r.group, old: stale, tone: { top: 'up', middle: '', bottom: 'down' }[r.group], title: { top: `Stronger than most ${many}`, middle: `About average for ${one}`, bottom: `Weaker than most ${many}` }[r.group],
      text: `Over its last two years it is in the ${{ top: 'top 30%', middle: 'middle 40%', bottom: 'bottom 30%' }[r.group]} of the ${many} we compare. We give ${many} one of three groups instead of a letter.`,
    };
  }
  if (r.kind !== 'standard') return none(NOT_RATED[r.kind] ?? 'We do not rate this kind of company yet.');
  if (!r.letter) return none(r.missing?.length ? `We could not read enough about its ${list(r.missing.map(m => FACTORS[m][0].toLowerCase()))} to give a letter.` : 'We could not read enough of its figures to give a letter.');
  if (age > TOO_OLD) return none('Our last rating is too old to show. It needs the company’s newest report.');
  return {
    letter: r.letter, ...LETTER_WORDS[r.letter],
    text: r.place >= 50 ? `Its score is higher than that of about ${Math.min(99, r.place)} in 100 companies we rate.` : `Its score is lower than that of about ${Math.min(99, 100 - r.place)} in 100 companies we rate.`,
    old: stale,
  };
}
