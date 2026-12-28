// Plans that members write themselves: the reason to own a stock, what they will do, and what should make
// them look again. Pure, so the pages, the emails and the daily job share it. Saved in member_plans,
// plan_watches and plan_log (supabase/migrations/20261226100000_member_plans.sql).

import { BLANK } from "@/lib/assistant/choices.mjs";
import { waiting } from "@/lib/watching.mjs";

export type WatchKind = "below" | "above" | "sales" | "grows" | "market" | "letter" | "boss" | "ask" | "date";
export type Watch = { kind: WatchKind; value: string; set_at: string; hit_at: string | null; hit_text: string | null };
export type Plan = { symbol: string; why: string; then_do: string; emails: boolean; /** wait until everything is true at once; missing until its migration has been run */ together?: boolean; answered_at: string | null; why_at: string; created_at: string };
export type Entry = { at: string; kind: "reason" | "happened" | "answer" | "decision" | "review" | "again"; text: string; price: number | null; /** for a decision: how sure they were, and why */ sure?: Sure | null; why?: string | null };

export const ANSWERS = { yes: "Yes", no: "No", unsure: "Not sure" } as const;
export type Answer = keyof typeof ANSWERS;
/** How sure they were when they decided, saved with the decision. */
export const SURE = { very: "Very sure", fairly: "Fairly sure", guess: "Just a guess" } as const;
export type Sure = keyof typeof SURE;
export const DECISIONS = { owner: ["Keep it", "Buy more", "Sell some", "Sell all", "Not yet"], other: ["Buy it", "Don’t buy", "Not yet"] };

/** Every kind of thing to watch, in the order of the page. `chip` is the button that adds it. */
export const WATCHES: { kind: WatchKind; chip: string; before: string; after?: string }[] = [
  { kind: "below", chip: "lower price", before: "It ends a day below $" },
  { kind: "above", chip: "higher price", before: "It ends a day above $" },
  { kind: "sales", chip: "slower sales", before: "Sales grow less than", after: "%" },
  { kind: "grows", chip: "faster sales", before: "Sales grow at least", after: "%" },
  { kind: "market", chip: "falling market", before: "The S&P 500 is", after: "% below its high" },
  { kind: "letter", chip: "weaker letter", before: "Our company letter falls to" },
  { kind: "boss", chip: "new manager", before: "A director or top manager changes" },
  { kind: "ask", chip: "my own question", before: "It reports. Ask me:" },
  { kind: "date", chip: "date", before: "It is" },
];

/** The value as it is saved, or null while it is not filled in or makes no sense. */
export function clean(kind: WatchKind, value: string): string | null {
  const v = value.trim(), n = v.replace(/[$,%\s]/g, "");
  if (kind === "below" || kind === "above") return /^\d{1,8}(\.\d{1,6})?$/.test(n) && Number(n) > 0 ? n : null;
  if (kind === "market") return /^\d{1,2}(\.\d{1,2})?$/.test(n) && Number(n) > 0 ? n : null;
  if (kind === "sales" || kind === "grows") return /^-?\d{1,4}(\.\d{1,2})?$/.test(n) ? n : null;
  if (kind === "letter") return /^[CDE]$/.test(v) ? v : null;
  if (kind === "date") return /^20\d\d-[01]\d-[0-3]\d$/.test(v) ? v : null;
  return v && !v.includes(BLANK) ? v.slice(0, 300) : null; // a number they still have to fill in
}

const filled = (watches: Watch[]) => watches.filter((w) => clean(w.kind, w.value) !== null);
/** Whether its things count only together. With a single one there is nothing to combine. */
export const joined = (p: Pick<Plan, "together"> | undefined, watches: Watch[]) => !!p?.together && filled(watches).length > 1;

/** Things that happened since they last answered "Is your reason still true?". A plan that waits for everything counts from the day all of it was true. */
export const fresh = (p: Pick<Plan, "answered_at" | "together"> | undefined, watches: Watch[]) =>
  !p || (joined(p, watches) && waiting(filled(watches))) ? [] : watches.filter((w) => w.hit_at && (!p.answered_at || w.hit_at > p.answered_at));

export type Stand = "none" | "quiet" | "look";
/** Where a plan stands: nothing to watch yet, nothing happened, or something they asked for did. */
export const standing = (p: Pick<Plan, "answered_at" | "together"> | undefined, watches: Watch[]): Stand => (!p || !watches.length ? "none" : fresh(p, watches).length ? "look" : "quiet");
export const STAND: Record<Stand, string> = { none: "No plan yet", quiet: "Quiet", look: "Look again" };

export const usd = (v: number, digits = 2) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
/** $90 or $86.78 */
export const neat = (v: number) => usd(v, v % 1 ? 2 : 0);

/** "above $96, or on Jun 1": what a plan waits for, in a few words. */
export function waitsFor(watches: Watch[], together = false): string {
  const parts = watches.filter((w) => together || !w.hit_at || ["sales", "grows", "boss", "ask"].includes(w.kind)).map((w) => ({
    below: () => `below ${neat(+w.value)}`, above: () => `above ${neat(+w.value)}`, sales: () => `sales under ${w.value}%`, grows: () => `sales up ${w.value}% or more`, market: () => `the S&P 500 ${w.value}% below its high`, letter: () => `letter ${w.value}`,
    boss: () => "a new manager", ask: () => "its next report", date: () => new Date(`${w.value}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" }),
  })[w.kind]());
  return together && parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts.join(", ");
}
