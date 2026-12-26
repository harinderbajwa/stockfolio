// What a function of the research companion gives back. Every figure and every quote is a fact with a name, a source
// and a day. An answer may only point to one of these: check.mjs throws away an answer with a figure of its own.

export type Fact = {
  /** what an answer points to, such as "NVDA.through"; unique within one result */ id: string;
  label: string; /** ready to show, such as "up 12%" */ text: string;
  /** the stock it is about, null when it is about all of them */ about: string | null;
  /** set when the figure has a direction, so an answer can't call a fall a rise */ sign?: 1 | -1;
  source: string; /** the day it stands for, YYYY-MM-DD */ date: string | null;
  /** the member's own words */ quote?: true;
};
export type Result = {
  title: string; facts: Fact[];
  /** what we do not know, or left out. Always shown, whatever an answer says */ unknown: string[];
};
export type Input = { stock?: string; days?: number; group?: string; percent?: number; kind?: string };

const pct = (v: number) => `${(Math.abs(v) * 100).toFixed(Math.abs(v) < 0.0995 ? 1 : 0)}%`;
export const share = (v: number) => (v > 0 && v < 0.0005 ? "under 0.1%" : pct(v));
export const usd = (v: number, digits = 2) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);

/** Collects the facts of one result. */
export function collect(title: string) {
  const facts: Fact[] = [], unknown: string[] = [];
  const add = (f: Fact) => { if (facts.some((x) => x.id === f.id)) throw new Error(`two facts called ${f.id}`); facts.push(f); };
  return {
    unknown,
    result: (): Result => ({ title, facts, unknown: [...new Set(unknown)] }),
    /** @param about a ticker, or null for all of their stocks */
    say(about: string | null, id: string, label: string, text: string | null | undefined, source: string, date: string | null = null) {
      if (text) add({ id: `${about ?? "all"}.${id}`, label, text, about, source, date });
    },
    quote(about: string, id: string, label: string, text: string | null | undefined, date: string | null) {
      if (text?.trim()) add({ id: `${about}.${id}`, label, text: text.trim(), about, source: "Your own notes", date, quote: true });
    },
    /** percentage points that something added to, or took from, a total */
    points(about: string | null, id: string, label: string, v: number, source: string, date: string | null = null) {
      const flat = Math.abs(v) < 0.0005;
      add({ id: `${about ?? "all"}.${id}`, label, text: flat ? "almost nothing" : `${v < 0 ? "took off" : "added"} ${(Math.abs(v) * 100).toFixed(1)} points`, about, source, date, ...(flat ? {} : { sign: v < 0 ? -1 : 1 } as const) });
    },
    move(about: string | null, id: string, label: string, v: number | null | undefined, source: string, date: string | null = null) {
      if (v == null || !Number.isFinite(v)) return;
      const flat = Math.abs(v) < 0.0005;
      add({ id: `${about ?? "all"}.${id}`, label, text: flat ? "unchanged" : `${v < 0 ? "down" : "up"} ${pct(v)}`, about, source, date, ...(flat ? {} : { sign: v < 0 ? -1 : 1 } as const) });
    },
  };
}
