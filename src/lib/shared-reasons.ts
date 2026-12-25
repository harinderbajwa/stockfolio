// Stocks whose reasons, in the member's own words, lean on the same thing. Pure. We only look for words, so
// it says that reasons "mention" something, never that they are the same or that this is good or bad.

/** Things outside a company that can turn many reasons true or false at once. What each company does by itself, such as
 *  paying a dividend or having good managers, is left out: it can fail for one and hold for the next. */
const THEMES: [name: string, words: RegExp][] = [
  ["AI", /\bAI\b|\bA\.I\.|\bgen ?ai\b|\bartificial intelligence\b/i],
  ["data centers", /\bdata ?-?cent(er|re)s?\b/i],
  ["chips", /\bsemi-?conductors?\b|\bsemis\b|\bGPUs?\b|(?<!\b(?:potato|corn|tortilla|chocolate|blue) ?-?)\bchips?\b/i],
  ["the cloud", /\bcloud\b/i],
  ["cyber security", /\bcyber ?-?(security|attacks?)\b|\bhack(ers?|ing|s)\b/i],
  ["interest rates", /\b(interest|mortgage|lower|higher|falling|rising) rates?\b|\brates? (cuts?|hikes?|rises?|rising|falls?|falling|come down|go down|go up|drops?)\b|\bthe fed\b|\bfederal reserve\b/i],
  ["inflation", /\binflation\b/i],
  ["a recession", /\brecessions?\b/i],
  ["tariffs", /\btariffs?\b|\btrade war\b/i],
  ["China", /\bchin(a|ese)\b/i],
  ["oil and gas prices", /(?<!\b(?:olive|palm|fish|cooking) )\boil\b|\bcrude\b|\bnatural gas\b|\bgas prices?\b/i],
  ["power demand", /\b(electricity|power|energy) (demand|use|needs?)\b|\bdemand for (more )?(electricity|power|energy)\b|\bnuclear\b/i],
  ["clean energy", /\b(clean|green|renewable|solar|wind) (energy|power)\b|\brenewables\b|\bsolar\b/i],
  ["electric cars", /\belectric (cars?|vehicles?)\b|\bEVs?\b/i],
  ["self-driving cars", /\bself-?driving\b|\bautonomous (cars?|vehicles?|driving)\b|\brobo-?taxis?\b/i],
  ["weight-loss drugs", /\bweight-? ?loss\b|\bGLP-?1s?\b|\bobesity\b/i],
  ["an older population", /\bag(e?ing|ed) (population|people|society)\b|\bolder (population|people)\b|\bbaby boomers?\b/i],
  ["defense spending", /\bdefen[sc]e (spending|budgets?|contracts?|orders?)\b|\bmilitary\b/i],
  ["housing", /\bhousing\b|\bhome ?-?(building|builders?|sales|prices)\b/i],
  ["travel", /\btravel(l?ers?|ling|ing)?\b|\btourism\b/i],
  ["online shopping", /\bonline (shopping|sales|stores?)\b|\be-?commerce\b/i],
  ["online ads", /\b(online|digital) (ads?|advertising)\b|\bad (spending|sales|market)\b/i],
  ["crypto", /\bcrypto(currency|currencies)?\b|\bbitcoin\b/i],
  ["the gold price", /\bgold (price|prices)\b|\bprice of gold\b/i],
];
/** Capital letters that name no one: abbreviations, days and months. */
const PLAIN = new Set("I IM IVE MR MRS DR UNITED STATES ID ILL A AI US USA UK EU U.S S&P ETF ETFS EPS PE IPO CEO CFO CEOS CFOS CTO FDA SEC PC PCS TV IT OK Q1 Q2 Q3 Q4 FY YOY ROE ROI FCF DCF R&D B2B SAAS GPU GPUS EV EVS JANUARY FEBRUARY MARCH APRIL MAY JUNE JULY AUGUST SEPTEMBER OCTOBER NOVEMBER DECEMBER MONDAY TUESDAY WEDNESDAY THURSDAY FRIDAY SATURDAY SUNDAY CHRISTMAS AMERICA AMERICAN AMERICANS BUY SELL HOLD FED FEDERAL RESERVE CHINA CHINESE BITCOIN".split(" "));

type Word = { text: string; first: boolean };
const wordsOf = (why: string): Word[] => [...why.matchAll(/[\p{L}\d][\p{L}\d&.’'-]*/gu)].map((m) => ({ text: m[0].replace(/[’']s$|[.’'-]+$/u, ""), first: /(^|[.!?:;\n"“(•-])\s*$/.test(why.slice(0, m.index)) }));
const capital = (w: string) => /^\p{Lu}/u.test(w);

/** Names in a reason, such as "Nvidia" or "Walmart". The first word of a sentence always has a capital, so it only counts
 *  when `known` from elsewhere. In A Reason Like This, or IN ONE LIKE THIS, capitals tell us nothing. */
function names(words: Word[], known?: Set<string>): string[] {
  const inside = words.filter((w) => !w.first && /^\p{L}/u.test(w.text));
  if (inside.length > 2 && inside.filter((w) => capital(w.text)).length > inside.length / 2) return [];
  return words.filter((w) => capital(w.text) && w.text.length > 1 && !PLAIN.has(w.text.toUpperCase().replace(/[’']/g, "").split("-")[0]) && (!w.first || known?.has(w.text.toLowerCase()))).map((w) => w.text);
}

export type Shared = { /** what the reasons mention, as "AI" or "Nvidia" */ about: string[]; /** the stocks, in the order given */ in: string[] };

/** What two or more reasons mention, with the most stocks first. Things found in exactly the same stocks stand together. */
export function sharedReasons(plans: { s: string; why: string }[]): Shared[] {
  const written = plans.filter((p) => p.why.trim()).map((p) => ({ ...p, words: wordsOf(p.why) }));
  const found = THEMES.map(([about, re]) => ({ about, in: written.filter((p) => re.test(p.why)).map((p) => p.s) }));
  const known = new Map(written.flatMap((p) => names(p.words)).map((n) => [n.toLowerCase(), n]));
  const each = written.map((p) => ({ s: p.s, has: new Set(names(p.words, new Set(known.keys())).map((n) => n.toLowerCase())) }));
  for (const [key, about] of known) found.push({ about, in: each.filter((p) => p.has.has(key)).map((p) => p.s) });
  const out = new Map<string, Shared>();
  for (const f of found) {
    if (f.in.length < 2) continue;
    const key = f.in.join(" "), had = out.get(key);
    if (had) had.about.push(f.about); else out.set(key, { about: [f.about], in: f.in });
  }
  return [...out.values()].sort((a, b) => b.in.length - a.in.length);
}

/** "A", "A and B" or "A, B and C" */
export const listed = (x: string[]) => (x.length < 2 ? x.join("") : `${x.slice(0, -1).join(", ")} and ${x.at(-1)}`);
