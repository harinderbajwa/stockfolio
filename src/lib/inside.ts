// What a member really owns of each company, counting the shares inside their funds. Pure. It only adds up:
// it never says whether that is too much. The funds' own reports come from data/fund-holdings.json.

export type FundFile = {
  /** another ticker of the same company: GOOG -> GOOGL */ also: Record<string, string>;
  /** main ticker -> name */ names: Record<string, string>;
  /** in: percent of the fund by main ticker, biggest first. stocks: percent of the fund in shares of any company */
  funds: Record<string, { day: string; report: string; stocks: number; in: Record<string, number> }>;
};
export type Inside = {
  also: Record<string, string>; names: Record<string, string>;
  funds: Record<string, { day: string; report: string; in: Record<string, number> }>;
  /** two funds and how much of them is the same, from 0 to 1 */ alike: { funds: [string, string]; part: number }[];
};

/** The biggest companies of each fund that are sent along. A smaller one can't come out on top of these. */
const BIGGEST = 25;
/** Two funds are named once at least half of them is the same. */
const SAME = 0.5;

/** The part of the file that these holdings need, or null when none of them is a fund we have a report of. */
export function pickInside(file: FundFile, held: string[]): Inside | null {
  const funds = held.filter((s) => Object.hasOwn(file.funds, s));
  if (!funds.length) return null;
  const also = Object.fromEntries(held.filter((s) => Object.hasOwn(file.also, s)).map((s) => [s, file.also[s]]));
  const wanted = new Set([...held.map((s) => also[s] ?? s), ...funds.flatMap((f) => Object.keys(file.funds[f].in).slice(0, BIGGEST))]);
  const names: Record<string, string> = {};
  for (const s of wanted) if (Object.hasOwn(file.names, s)) names[s] = file.names[s];
  const alike = funds.flatMap((a, i) => funds.slice(i + 1).map((b) => {
    const x = file.funds[a].in, y = file.funds[b].in;
    return { funds: [a, b] as [string, string], part: Object.keys(x).reduce((t, s) => t + Math.min(x[s], y[s] ?? 0), 0) / 100 };
  })).filter((p) => p.part >= SAME).sort((a, b) => b.part - a.part);
  return {
    also, names, alike,
    funds: Object.fromEntries(funds.map((f) => [f, { day: file.funds[f].day, report: file.funds[f].report, in: Object.fromEntries(Object.entries(file.funds[f].in).filter(([s]) => wanted.has(s))) }])),
  };
}

export type Owned = { s: string; name: string; /** parts of all their money, from 0 to 1 */ direct: number; through: number; /** the funds that hold it, the largest part first */ funds: string[] };

/** Every company inside their funds, with what they own of it directly and through funds. The largest first. */
export function reallyOwned(inside: Inside, lines: { s: string; part: number | null }[]): Owned[] {
  const found = new Map<string, Owned & { by: [string, number][] }>();
  const of = (s: string) => { const x = found.get(s) ?? { s, name: inside.names[s] ?? s, direct: 0, through: 0, funds: [], by: [] }; found.set(s, x); return x; };
  for (const { s, part } of lines) {
    if (!part) continue;
    const fund = Object.hasOwn(inside.funds, s) ? inside.funds[s] : null;
    if (!fund) { of(inside.also[s] ?? s).direct += part; continue; }
    for (const [c, percent] of Object.entries(fund.in)) { const x = of(c), got = (part * percent) / 100; x.through += got; x.by.push([s, got]); }
  }
  return [...found.values()].filter((x) => x.through > 0).map(({ by, ...x }) => ({ ...x, funds: by.sort((a, b) => b[1] - a[1]).map(([f]) => f) }))
    .sort((a, b) => b.direct + b.through - a.direct - a.through);
}
