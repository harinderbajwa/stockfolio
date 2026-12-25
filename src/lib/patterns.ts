// A member's own patterns, from decisions we have looked back on. Pure. It only counts what they did and what
// came of it, never what to do about it, and says nothing below ENOUGH cases.
import { ENOUGH, tally, type LookBack } from "@/lib/look-back";
import { ANSWERS, DECISIONS, type Sure } from "@/lib/plans";

const judged = (x: LookBack) => x.ready && (x.held === ANSWERS.yes || x.held === ANSWERS.no);
const share = (n: number, of: number) => `${n} of ${of}`;

/** What came of one kind of decision, or null while there are too few. "Not yet" means something else for a stock they own. */
function kind(list: LookBack[], what: string, owns: boolean): string | null {
  const both = what === "Not yet", own = list.filter((x) => x.what === what && (!both || !!x.owned === owns)), told = own.filter(judged), priced = own.filter((x) => x.ready && x.moved && x.moved.way !== "even");
  const parts = [
    told.length >= ENOUGH && `reason ${share(told.filter((x) => x.held === ANSWERS.yes).length, told.length)}`,
    priced.length >= ENOUGH && `price ${share(priced.filter((x) => x.moved!.way === "with").length, priced.length)}`,
  ].filter(Boolean);
  return parts.length ? `“${what}”${both ? owns ? " for a stock you own" : " for a stock you don’t own" : ""} before: right on ${parts.join(", ")}.` : null;
}

/** What they did with a stock they own after saying that their reason was no longer true. Needs no waiting. */
function doubt(list: LookBack[]): string | null {
  const own = list.filter((x) => x.owned && x.said === ANSWERS.no);
  return own.length >= ENOUGH ? `Reason no longer true: you kept the stock ${share(own.filter((x) => x.wants).length, own.length)} times.` : null;
}

/** The patterns that bear on the decision they are making. `said` is their answer to "Is your reason still true?" today. */
export const patternsFor = (list: LookBack[], what: string, owns: boolean, said: string | null) =>
  [kind(list, what, owns), owns && said === ANSWERS.no ? doubt(list) : null].filter((x): x is string => !!x);

/** How often their reason held at each level of sureness, where there are enough. */
export const sureness = (list: LookBack[]): Partial<Record<Sure, string>> =>
  Object.fromEntries(tally(list).sure.filter((k) => k.of >= ENOUGH).map((k) => [k.k, `reason held ${share(k.held, k.of)}`]));

/** Every pattern there is, for "Your decisions". */
export const allPatterns = (list: LookBack[]) =>
  [...DECISIONS.owner.map((w) => kind(list, w, true)), ...DECISIONS.other.map((w) => kind(list, w, false)), doubt(list)].filter((x): x is string => !!x);
