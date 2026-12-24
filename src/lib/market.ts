// "Markets today": how the main markets and the 11 parts of the US stock market moved, and whether
// there is a reason for it. Pure, so the server, the page and tests can share it.
//
// A cause is never made up. Each move is first compared with the usual moves of the last 60 trading
// days. Most days are ordinary, and then the text says so. For a bigger move it looks, in this order,
// at things that can be checked: the whole market, a linked price such as oil, one very large
// company. News is quoted as news, and when nothing fits the text says that no reason was found.

/** What one price did: closes by day, oldest first, up to and with the day shown. */
export type Series = { day: string; /** price at each day, the last one being the latest price */ days: string[]; prices: number[]; /** trading now */ open: boolean };
export type News = { title: string; publisher: string; url: string; at: number };
export type Company = { s: string; name: string; /** market value in dollars */ cap: number; /** move of the day, 0.01 = 1% */ move: number };

export type Kind = "normal" | "market" | "own" | "big";
export type Item = {
  id: string; name: string; /** its usual name in the financial press, when ours is plainer */ aka: string | null;
  day: string; open: boolean;
  /** 0.01 = 1%. For the interest rate, the change in percentage points. */ move: number; level: number;
  kind: Kind;
  /** the answer in a few words, then in a sentence or two */ title: string; text: string;
  companies: Company[];
  news: News[];
};
export type Markets = {
  day: string; open: boolean; /** when this was put together, in ms */ at: number;
  title: string; items: { us: Item[]; world: Item[]; sectors: Item[] };
  /** US economic reports of that day. Null when they could not be loaded. */ reports: string[] | null;
};

type Def = { id: string; sym: string; name: string; aka?: string; /** what it is called inside a sentence */ say?: string };

export const US: Def[] = [
  { id: "sp500", sym: "^GSPC", name: "S&P 500", say: "The S&P 500" },
  { id: "nasdaq", sym: "^IXIC", name: "Nasdaq", say: "The Nasdaq" },
  { id: "dow", sym: "^DJI", name: "Dow", say: "The Dow" },
  { id: "small", sym: "^RUT", name: "Small firms", aka: "Russell 2000", say: "Small companies as a group" },
];
export const WORLD: Def[] = [
  { id: "europe", sym: "^STOXX50E", name: "Europe", aka: "Euro Stoxx 50", say: "The European market" },
  { id: "japan", sym: "^N225", name: "Japan", aka: "Nikkei 225", say: "The Japanese market" },
  { id: "hongkong", sym: "^HSI", name: "Hong Kong", aka: "Hang Seng", say: "The Hong Kong market" },
  { id: "oil", sym: "CL=F", name: "Oil", aka: "US crude oil", say: "Oil" },
  { id: "gold", sym: "GC=F", name: "Gold", say: "Gold" },
  { id: "rate", sym: "^TNX", name: "10-year rate", aka: "10-year US Treasury yield", say: "The 10-year interest rate" },
  { id: "bitcoin", sym: "BTC-USD", name: "Bitcoin", say: "Bitcoin" },
];
/** `screen` is Yahoo's list of the largest companies in it, `linked` the prices it can depend on. */
export const SECTORS: (Def & { screen: string; linked: string[] })[] = [
  { id: "tech", sym: "XLK", name: "Technology", screen: "ms_technology", linked: ["rate"] },
  { id: "media", sym: "XLC", name: "Media & web", aka: "Communication services: internet, media and phone companies", screen: "ms_communication_services", linked: [] },
  { id: "shopping", sym: "XLY", name: "Shopping", aka: "Consumer discretionary: shops, cars and travel", screen: "ms_consumer_cyclical", linked: ["rate"] },
  { id: "finance", sym: "XLF", name: "Finance", aka: "Financials", screen: "ms_financial_services", linked: ["rate"] },
  { id: "health", sym: "XLV", name: "Health care", screen: "ms_healthcare", linked: [] },
  { id: "industry", sym: "XLI", name: "Industry", aka: "Industrials", screen: "ms_industrials", linked: [] },
  { id: "everyday", sym: "XLP", name: "Daily goods", aka: "Consumer staples: food, drinks and household goods", screen: "ms_consumer_defensive", linked: ["rate"] },
  { id: "energy", sym: "XLE", name: "Energy", screen: "ms_energy", linked: ["oil"] },
  { id: "materials", sym: "XLB", name: "Materials", screen: "ms_basic_materials", linked: ["gold"] },
  { id: "property", sym: "XLRE", name: "Property", aka: "Real estate", screen: "ms_real_estate", linked: ["rate"] },
  { id: "utilities", sym: "XLU", name: "Utilities", screen: "ms_utilities", linked: ["rate"] },
];
export const ALL = [...US, ...WORLD, ...SECTORS];

/** How many past days a move is compared with, and how many a link between two prices is measured over. */
const COMPARED = 60, YEAR = 250;
/** A move is bigger than usual when it beats this share of those days: about one day in five. */
const UNUSUAL = 0.8;
/** How closely two prices must have moved together over the past year before one can explain the other. */
const LINKED = 0.25;

const isRate = (id: string) => id === "rate";
/** Moves from one day to the next. The interest rate counts in percentage points. */
export const moves = (s: Series, id = "") => s.prices.slice(1).map((p, i) => (isRate(id) ? p - s.prices[i] : p / s.prices[i] - 1));

/** The share of the last 60 days before the last that moved less than the last one did, and how many moved at least as much. */
export function size(all: number[]): { share: number; more: number; of: number } | null {
  const past = all.slice(-COMPARED - 1, -1), now = Math.abs(all.at(-1) ?? NaN);
  if (past.length < COMPARED || !isFinite(now)) return null;
  const more = past.filter((m) => Math.abs(m) >= now).length;
  return { share: 1 - more / past.length, more, of: past.length };
}

const mean = (a: number[]) => a.reduce((t, x) => t + x, 0) / a.length;
/** How two lists of moves went together: `beta` is how much `a` moved per move of `b`. */
export function together(a: number[], b: number[]): { beta: number; corr: number } {
  const ma = mean(a), mb = mean(b);
  let ab = 0, aa = 0, bb = 0;
  a.forEach((x, i) => { ab += (x - ma) * (b[i] - mb); aa += (x - ma) ** 2; bb += (b[i] - mb) ** 2; });
  return { beta: bb ? ab / bb : 0, corr: aa && bb ? ab / Math.sqrt(aa * bb) : 0 };
}

/** Moves of several prices over the same days: only days that all of them have. The last is the day shown. */
export function align(list: { s: Series; id: string }[]): number[][] | null {
  const maps = list.map(({ s }) => new Map(s.days.map((d, i) => [d, s.prices[i]])));
  const days = list[0].s.days.filter((d) => maps.every((m) => m.has(d))).slice(-YEAR - 2);
  if (days.length < COMPARED + 2 || days.at(-1) !== list[0].s.day) return null;
  return list.map(({ s, id }, i) => moves({ ...s, days, prices: days.map((d) => maps[i].get(d)!) }, id));
}

/** A sector's move split into what the whole market did and what is its own. */
export function split(sector: Series, market: Series): { own: number[]; market: number } | null {
  const both = align([{ s: sector, id: "" }, { s: market, id: "" }]);
  if (!both) return null;
  const { beta } = together(both[0].slice(0, -1), both[1].slice(0, -1));
  return { own: both[0].map((m, i) => m - beta * both[1][i]), market: both[1].at(-1)! };
}

/** The price a sector's own move goes with: linked over the past year, with a bigger move than usual today, in the fitting direction. */
export function linkedPrice(own: number[], sector: Series, market: Series, linked: { id: string; s: Series }[]): { id: string; move: number } | null {
  let best: { id: string; move: number; pull: number } | null = null;
  for (const l of linked) {
    const three = align([{ s: sector, id: "" }, { s: market, id: "" }, l]);
    if (!three) continue;
    const { beta: b } = together(three[0].slice(0, -1), three[1].slice(0, -1));
    const rest = three[0].map((m, i) => m - b * three[1][i]), other = three[2];
    const { beta, corr } = together(rest.slice(0, -1), other.slice(0, -1)), today = other.at(-1)!;
    const pull = beta * today;
    if (Math.abs(corr) < LINKED || (size(other)?.share ?? 0) < 0.6) continue;
    // It must account for a good part of the move, not just point the same way.
    if (pull / own.at(-1)! < 0.33) continue;
    if (!best || Math.abs(pull) > Math.abs(best.pull)) best = { id: l.id, move: today, pull };
  }
  return best && { id: best.id, move: best.move };
}

/** The one company behind at least half of what a sector's largest companies gained or lost, if there is one. */
export function oneCompany(list: Company[], move: number): Company | null {
  const total = list.reduce((t, c) => t + c.cap * c.move, 0);
  if (!total || total > 0 !== move > 0) return null;
  const top = [...list].sort((a, b) => Math.abs(b.cap * b.move) - Math.abs(a.cap * a.move))[0];
  return (top.cap * top.move) / total >= 0.5 && Math.abs(top.move) >= 0.02 ? top : null;
}

/** "0.7%", or "0.05 points" for the interest rate. Without a sign. */
export const amount = (move: number, id = "") => (isRate(id) ? `${Math.abs(move).toFixed(2)} points` : `${(Math.abs(move) * 100).toFixed(1)}%`);
/** Too small to call up or down once rounded. */
export const flat = (move: number, id = "") => Math.abs(move) < (isRate(id) ? 0.005 : 0.0005);
const went = (move: number, id = "") => (flat(move, id) ? "hardly moved" : `${move > 0 ? "rose" : "fell"} ${amount(move, id)}`);
const usual = (z: { more: number; of: number }) => (z.more === 0 ? `the biggest move in ${z.of} trading days` : z.more === 1 ? `only 1 of the last ${z.of} trading days moved this much or more` : `${z.more} of the last ${z.of} trading days moved this much or more`);
const today = (s: Series) => (s.open ? " so far today" : "");

type Answer = Pick<Item, "kind" | "title" | "text">;
const say = (d: Def) => d.say ?? d.name;

/** For a market or a price on its own. */
export function readMarket(d: Def, s: Series, hasNews: boolean): Answer {
  const all = moves(s, d.id), move = all.at(-1)!, z = size(all);
  if (!z) return { kind: "normal", title: "Not enough past prices to compare", text: `${say(d)} ${went(move, d.id)}.` };
  if (z.share < UNUSUAL) return { kind: "normal", title: "Normal movement", text: `${say(d)} ${went(move, d.id)}${today(s)}. That is ordinary: ${usual(z)}. A move like this does not need a reason.` };
  return {
    kind: "big", title: hasNews ? "Bigger than usual, and in the news" : "Bigger than usual, no clear reason found",
    text: `${say(d)} ${went(move, d.id)}${today(s)}. That is more than usual: ${usual(z)}. ${hasNews ? "The news below links it to something, which may or may not be the whole reason." : "We found no headline that explains it."}`,
  };
}

/** For one part of the US market. `named` is the company behind it, when there is one. */
export function readSector(d: Def, s: Series, market: Series, linked: { id: string; s: Series }[], companies: Company[], hasNews: boolean): Answer & { named: Company | null } {
  const parts = split(s, market), move = moves(s).at(-1)!, z = size(moves(s)), o = parts && size(parts.own), named = null;
  const start = `${d.name} shares ${went(move)}${today(s)}`;
  if (!parts || !z || !o) return { kind: "normal", title: "Not enough past prices to compare", text: `${start}.`, named };
  const own = parts.own.at(-1)!, versus = `the S&P 500 ${went(parts.market)}`;

  if (o.share < UNUSUAL) {
    if (z.share < UNUSUAL) return { kind: "normal", title: "Normal movement", text: `${start}, and ${versus}. That is ordinary for this group: ${usual(z)}. It does not need a reason.`, named };
    return { kind: "market", title: "Moving with the whole market", text: `${start}, and ${versus}. For this group that fits what the whole market did, so look at the market for the reason.`, named };
  }
  const apart = `${start} while ${versus}. That is ${own > 0 ? "better" : "worse"} than this group usually does on such a day`;
  const link = linkedPrice(parts.own, s, market, linked);
  if (link) {
    const l = WORLD.find((w) => w.id === link.id)!, better = own > 0 ? "better" : "worse";
    return { kind: "own", title: `${link.id === "rate" ? "Interest rates" : l.name} ${link.move > 0 ? "rose" : "fell"}`, text: `${apart}. A likely reason: ${say(l)[0].toLowerCase() + say(l).slice(1)} ${went(link.move, link.id)}. Over the past year this group has tended to do ${better} than the market when ${link.id === "rate" ? "that rate" : "it"} ${link.move > 0 ? "rose" : "fell"}.`, named };
  }
  // A company can only explain a move of its own direction.
  const one = own > 0 === move > 0 ? oneCompany(companies, move) : null;
  if (one) return { kind: "own", title: `Mostly ${one.name}`, text: `${apart}. Most of it comes from one very large company: ${one.name} ${went(one.move)}.`, named: one };
  if (hasNews) return { kind: "own", title: "On its own, and in the news", text: `${apart}. The news below links it to something, which may or may not be the whole reason.`, named };
  return { kind: "own", title: "On its own, no clear reason found", text: `${apart}. We found no linked price, single company or headline that explains it. It may just be more people buying or selling this group than usual.`, named };
}

/** The whole US market in a few words. */
export function headline(us: Item[], sectors: Item[]): string {
  const sp = us.find((i) => i.id === "sp500");
  if (!sp) return "Markets today";
  const up = sectors.filter((s) => s.move > 0 && !flat(s.move)).length, down = sectors.filter((s) => s.move < 0 && !flat(s.move)).length;
  const little = Math.abs(sp.move) < 0.0015;
  const says = little ? "Stocks are little changed" : `Stocks are ${sp.kind === "big" ? "well " : ""}${sp.move > 0 ? "up" : "down"}`;
  // The groups can say something else than the index, which a few giant companies can carry.
  const against = little ? 0 : sp.move > 0 ? down : up;
  return against >= 6 ? `Stocks are ${sp.move > 0 ? "up, but most groups fell" : "down, but most groups rose"}` : says;
}

const UP = /^(rises?|rising|rose|gains?|gained|climb\w*|higher|rall(y|ies|ied)|jump\w*|surg\w+|soar\w*|advanc\w+|rebound\w*|up|tops?|recover\w*)$/i;
const DOWN = /^(falls?|falling|fell|slips?|slipped|dips?|dipped|drops?|dropped|lower|slid\w*|sinks?|sank|tumbl\w*|down|loss\w*|lose\w*|lost|declin\w*|retreat\w*|slump\w*|plung\w*|eases?|eased|sell-?off)$/i;
/** "Stocks fall after ...": what happened comes first, then the reason. */
const AFTER = /\b(as|after|amid|on|following|due to|because of|because|with)\b/i;
/** "Trade truce lifts stocks": the reason comes first. */
const LIFTS = /^(.{4,}?)\b(lifts?|boosts?|fuels?|spurs?|helps?|supports?|buoys?)\b(.+)$/i, PRESSES = /^(.{4,}?)\b(weighs? on|drags?|pressures?|hits?|damps?|hurts?|batters?|rattles?)\b(.+)$/i;
/** News desks that report on markets. Yahoo also lists stock tips and press releases, which are left out. */
const DESKS = /^(reuters|associated press|bloomberg|the wall street journal|wall street journal|yahoo finance|mt newswires|afp|investing\.com|barchart|cnbc|marketwatch|barron|financial times|investopedia|investorshub|investor's business daily|business insider|cnn|fortune|usa today|coindesk)/i;

const shares = (of: string) => new RegExp(`\\b(${of}) (stocks?|shares?|equities|sector)\\b`, "i");
const abroad = (of: string) => new RegExp(`\\b(${of}) (stocks?|shares?|equities|bourses|(stock )?markets?)\\b`, "i");
const WALL_STREET = /^(stocks?|shares|equities|(stock |equity )?futures)\b|\b(us|u\.s\.|american) (stocks?|shares|equit(y|ies)|(stock |equity )?futures)\b|\bwall st(reet)?\b|\bs&p 500\b|\bdow\b|\bnasdaq\b/i;
/** Words a headline must have to be about the thing itself. */
const TOPIC: Record<string, RegExp> = {
  sp500: WALL_STREET, nasdaq: WALL_STREET, dow: WALL_STREET, small: WALL_STREET,
  europe: new RegExp(`${abroad("european|europe").source}|\\bstoxx\\b`, "i"), japan: new RegExp(`${abroad("japan|japanese|asian?|tokyo").source}|\\bnikkei\\b`, "i"),
  hongkong: new RegExp(`${abroad("hong kong|chinese|china|asian?").source}|\\bhang seng\\b`, "i"),
  oil: /\b(oil|crude)\b(?! (stocks|shares|producers|majors))/i, gold: /\bgold\b(?! (stocks|shares|miners))/i, rate: /\b(treasury|bond|10-year)( treasury)? yields?\b/i, bitcoin: /\bbitcoin\b/i,
  tech: new RegExp(`${shares("tech|technology|chip|semiconductor|software|ai").source}|\\bchipmakers\\b`, "i"), media: shares("media|internet|telecom|communications?"),
  shopping: new RegExp(`${shares("retail|consumer|auto|homebuilder|travel").source}|\\bretailers\\b`, "i"), finance: new RegExp(`${shares("bank|banking|financial|insurance").source}|\\bbanks\\b`, "i"),
  health: new RegExp(`${shares("health ?care|pharma|drug|biotech|health insurer").source}|\\bdrugmakers\\b`, "i"), industry: new RegExp(`${shares("industrial|defense|airline|aerospace").source}|\\bairlines\\b`, "i"),
  everyday: shares("staples|consumer staples|food|beverage"), energy: new RegExp(`${shares("energy|oil").source}|\\boil (producers|majors)\\b`, "i"),
  materials: new RegExp(`${shares("materials|mining|metal|gold|chemical").source}|\\bminers\\b`, "i"), property: new RegExp(`${shares("real estate|property").source}|\\breits\\b`, "i"), utilities: new RegExp(`${shares("utility|utilities|power").source}|\\butilities\\b`, "i"),
};

/** The first word that says up (1) or down (-1), or 0. */
function way(text: string): number {
  for (const w of text.split(/[^\w-]+/)) if (UP.test(w)) return 1; else if (DOWN.test(w)) return -1;
  return 0;
}

/**
 * Whether a headline gives a reason for this move: it is about this thing, names a reason, and says
 * that it went the way it did. Strict on purpose: a missing headline is better than a wrong one.
 */
export function explains(title: string, id: string, move: number): boolean {
  const t = title.replace(/^(update|[^:]*\btoday\b[^:]*): */i, ""), topic = TOPIC[id];
  if (!topic || flat(move, id) || /\?|^sector update|exchange-traded funds/i.test(t)) return false;
  const dir = move > 0 ? 1 : -1, cut = t.search(AFTER);
  if (cut > 0) {
    const first = t.slice(0, cut), at = first.search(topic);
    if (at >= 0 && way(first.slice(at)) === dir) return true;
  }
  const verb = t.match(dir > 0 ? LIFTS : PRESSES);
  return !!verb && topic.test(verb[3].trim());
}

/** Before the market opens, headlines are about what may come. Once it has traded, they count for less. */
const EARLY = /\b(futures|pre-?(bell|market)|before the bell)\b/i;
/** The best two headlines for a move, newest first. `from` and `to` are in seconds since 1970. */
export function pickNews(all: News[], id: string, move: number, from: number, to: number): News[] {
  const fit = all.filter((n) => n.at >= from && n.at < to && DESKS.test(n.publisher) && explains(n.title, id, move));
  const late = (n: News) => (EARLY.test(n.title) ? 1 : 0);
  return fit.sort((a, b) => late(a) - late(b) || b.at - a.at).slice(0, 2);
}
