// A stock next to the fund that follows its own industry: oil stocks, home builders, regional banks.
//
// Only some industries move together closely enough for this to say more than the S&P 500 does. Which
// ones was tested on past prices with the limit set beforehand (GROUP_TEST), and only those may say how
// much of a fall matches the industry. For the others the page can show what the fund did, as a plain
// fact, and nothing more. Moving together never proves a cause. Pure functions, no I/O.
import { YEAR } from './risk.js';

/**
 * What testing showed (Dec 2026: month ends from 2015 to 2026, up to 12 years of daily prices). A fund is
 * used only if the usual miss was at least 10% smaller than with the S&P 500, over one month and three,
 * on 499 large US stocks and again on 1,282 others. 12 of 38 passed. `falls`: falls of 15% or more in
 * three months among the 409 stocks those funds stand for. `closer`: how often the fund came closer to
 * the real fall than the S&P 500 did, in percent, and `smaller` by how much the usual miss shrank.
 * Whether a fall matched the industry said nothing about the next three months. Today's lists of
 * companies were used, so ones that failed are missing. Measure again after changing anything here.
 */
export const GROUP_TEST = { funds: 38, passed: 12, stocks: 409, from: 2015, to: 2026, falls: 4924, closer: 84, smaller: 41 };

/** Funds that passed. */
const PASSED = new Set(['XLE', 'XOP', 'OIH', 'XLU', 'KRE', 'KCE', 'KIE', 'ITB', 'JETS', 'GDX', 'URA', 'REM']);

/** Fund, and what its companies are called inside a sentence. */
const FUNDS = {
  XLK: 'technology stocks', XLC: 'media and internet stocks', XLY: 'shopping and travel stocks', XLF: 'finance stocks', XLV: 'health care stocks', XLI: 'industrial stocks',
  XLP: 'everyday goods stocks', XLE: 'energy stocks', XLB: 'materials stocks', XLRE: 'property stocks', XLU: 'utility stocks',
  SMH: 'chip stocks', IGV: 'software stocks', XBI: 'biotech stocks', IHI: 'medical device stocks', IHF: 'health insurers and hospitals', KRE: 'regional bank stocks', KBE: 'bank stocks',
  KCE: 'investment firms', KIE: 'insurance stocks', ITB: 'home builders', ITA: 'defense and aircraft stocks', JETS: 'airline stocks', IYT: 'transport stocks', XOP: 'oil and gas producers',
  OIH: 'oil service stocks', GDX: 'gold and silver miners', COPX: 'copper miners', SLX: 'steel stocks', XRT: 'retail stocks', PPH: 'drug makers', FDN: 'internet stocks', TAN: 'solar stocks',
  URA: 'uranium stocks', PEJ: 'travel and leisure stocks', REZ: 'apartment owners', REM: 'mortgage trusts',
};
/** The tickers of these funds. */
export const FUND_LIST = Object.keys(FUNDS);
/** @param {string} fund @returns {string | null} what its companies are called, such as "chip stocks" */
export const nameOfGroup = fund => FUNDS[fund] ?? null;
/** Yahoo's sector and industry names. An industry without a fund of its own goes by its sector. */
const SECTORS = {
  'Technology': 'XLK', 'Communication Services': 'XLC', 'Consumer Cyclical': 'XLY', 'Financial Services': 'XLF', 'Healthcare': 'XLV', 'Industrials': 'XLI',
  'Consumer Defensive': 'XLP', 'Energy': 'XLE', 'Basic Materials': 'XLB', 'Real Estate': 'XLRE', 'Utilities': 'XLU',
};
const INDUSTRIES = {
  'Semiconductors': 'SMH', 'Semiconductor Equipment & Materials': 'SMH', 'Software - Application': 'IGV', 'Software - Infrastructure': 'IGV', 'Biotechnology': 'XBI',
  'Medical Devices': 'IHI', 'Medical Instruments & Supplies': 'IHI', 'Healthcare Plans': 'IHF', 'Medical Care Facilities': 'IHF', 'Banks - Regional': 'KRE', 'Banks - Diversified': 'KBE',
  'Capital Markets': 'KCE', 'Insurance - Property & Casualty': 'KIE', 'Insurance - Life': 'KIE', 'Insurance - Diversified': 'KIE', 'Insurance - Reinsurance': 'KIE', 'Insurance - Specialty': 'KIE',
  'Insurance Brokers': 'KIE', 'Residential Construction': 'ITB', 'Aerospace & Defense': 'ITA', 'Airlines': 'JETS', 'Railroads': 'IYT', 'Trucking': 'IYT', 'Integrated Freight & Logistics': 'IYT',
  'Oil & Gas E&P': 'XOP', 'Oil & Gas Equipment & Services': 'OIH', 'Gold': 'GDX', 'Silver': 'GDX', 'Copper': 'COPX', 'Steel': 'SLX', 'Specialty Retail': 'XRT', 'Apparel Retail': 'XRT',
  'Department Stores': 'XRT', 'Drug Manufacturers - General': 'PPH', 'Drug Manufacturers - Specialty & Generic': 'PPH', 'Internet Content & Information': 'FDN', 'Internet Retail': 'FDN',
  'Solar': 'TAN', 'Uranium': 'URA', 'Travel Services': 'PEJ', 'Lodging': 'PEJ', 'Resorts & Casinos': 'PEJ', 'Restaurants': 'PEJ', 'REIT - Residential': 'REZ', 'REIT - Mortgage': 'REM',
};

/**
 * The fund for a company's industry.
 * @param {string | null | undefined} sector
 * @param {string | null | undefined} industry Yahoo writes it both as "Banks - Regional" and "Banks—Regional"
 * @returns {{ fund: string, name: string, tested: boolean } | null}
 */
export function groupFor(sector, industry) {
  const fund = INDUSTRIES[(industry ?? '').replace(/\s*—\s*/g, ' - ')] ?? SECTORS[sector ?? ''];
  return fund ? { fund, name: FUNDS[fund], tested: PASSED.has(fund) } : null;
}

/**
 * Whether a company belongs to what a fund stands for. A chip company counts as a chip stock and as a technology stock.
 * @param {string} fund
 * @param {string | null | undefined} sector
 * @param {string | null | undefined} industry
 */
export const inGroup = (fund, sector, industry) => groupFor(null, industry)?.fund === fund || SECTORS[sector ?? ''] === fund;

/** Fewest days in common with the fund, in the year before, to say how closely they moved. */
const ENOUGH = 200;

/** How much `stock` moved for each move of `fund`, over the year of trading up to `from`. Null with too little history. */
function pull(stock, fund, from) {
  const end = stock.findLastIndex(b => b.t <= from), at = new Map(fund.map((b, i) => [b.t, i]));
  const pairs = [];
  for (let i = Math.max(1, end - YEAR + 1); i <= end; i++) {
    const j = at.get(stock[i].t);
    if (j > 0 && fund[j - 1].t === stock[i - 1].t) pairs.push([Math.log(fund[j].c / fund[j - 1].c), Math.log(stock[i].c / stock[i - 1].c)]);
  }
  if (pairs.length < ENOUGH) return null;
  const mean = k => pairs.reduce((t, p) => t + p[k], 0) / pairs.length, mx = mean(0), my = mean(1);
  let xy = 0, xx = 0;
  for (const [x, y] of pairs) { xy += (x - mx) * (y - my); xx += (x - mx) ** 2; }
  return xx ? xy / xx : null;
}

/**
 * What the fund did over the same days, and for a fund that passed the test, the move that alone would suggest.
 * @param {{ t: string, c: number }[]} stock closed daily candles, oldest first
 * @param {{ t: string, c: number }[]} fund
 * @param {string} from first and last day of the stretch
 * @param {string} to
 * @param {boolean} tested
 * @returns {{ move: number, beta: number | null, suggested: number | null, share: number | null } | null}
 *   share: how much of the stock's move that is, from 0 to 1. Null when it points the other way or the fund did not pass
 */
export function besideGroup(stock, fund, from, to, tested) {
  const a = fund.findLast(b => b.t <= from), z = fund.findLast(b => b.t <= to), s0 = stock.findLast(b => b.t <= from), s1 = stock.findLast(b => b.t <= to);
  if (!a || !z || !s0 || !s1) return null;
  const move = z.c / a.c - 1, beta = tested ? pull(stock, fund, from) : null;
  if (beta == null) return { move, beta: null, suggested: null, share: null };
  const like = beta * Math.log(z.c / a.c), real = Math.log(s1.c / s0.c);
  return { move, beta, suggested: Math.exp(like) - 1, share: real && like / real > 0 ? Math.min(1, like / real) : 0 };
}

/** "about half", for a share between 0 and 1. */
export function shareInWords(x) {
  return x >= 0.95 ? 'all' : x >= 0.85 ? 'most' : x >= 0.71 ? 'about three quarters' : x >= 0.6 ? 'about two thirds' : x >= 0.42 ? 'about half' : x >= 0.29 ? 'about a third' : x >= 0.2 ? 'about a quarter' : 'little';
}
