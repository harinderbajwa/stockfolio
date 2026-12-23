import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";

// Earnings announcements that the outlook parser read badly or is unsure about, for /admin/outlooks.
// data/outlooks/filings.json is made outside the app, by running the parser over the filings.
// Two kinds of trouble are kept apart: "wrong" was measured against an answer read by hand,
// "unsure" is only the parser's own doubt, so no accuracy can be given for it.

export type Figure = [measure: "eps" | "sales", basis: "gaap" | "adj" | "total" | "organic", unit: "usd" | "pct", period: string, low: number, high: number];
export type MistakeId = keyof typeof MISTAKES;
export type Mistake = [kind: MistakeId, read: Figure | null, answer: Figure | null, source: string];
export type Doubt = [reason: string, text: string];
type Base = { s: string; d: string; cik: number; acc: string; why: Doubt[] };
export type Wrong = Base & { state: "wrong"; set: "rules" | "check"; right: number; read: number; there: number; bad: Mistake[] };
export type Unsure = Base & { state: "unsure"; got: Figure[] };
export type Filing = Wrong | Unsure;
export type OutlookData = {
  from: string; to: string; stocks: number;
  counts: Record<"read" | "noText" | "hand" | "handRight" | "handSure" | "handSureBad" | "handWhy" | "handWhyBad" | "wrong" | "unsure" | "sureFigures" | "sureNone", number>;
  /** For each doubt: how many hand-read filings had it, and how many of those had a real mistake. */
  kinds: Record<string, [seen: number, mistaken: number]>;
  filings: Filing[];
};

/** The last check: 200 filings picked at random that no rule had been written from (Dec 22 2026). */
export const CHECK = { filings: 200, sure: 117, right: [73, 78], found: [73, 85], mark: 95, foundMark: 80 } as const;

export const MISTAKES = {
  missed: { name: "Missed a figure", means: "The filing gives an outlook figure that the parser did not pick up." },
  extra: { name: "Took a figure that is not an outlook", means: "For example last quarter's result, one part of the company, or an older outlook." },
  value: { name: "Wrong number", means: "Right measure and period, but a different number." },
  period: { name: "Wrong period", means: "Right number, but given to the wrong quarter or year." },
  measure: { name: "Sales and earnings mixed up", means: "Right number, but taken as sales when it is earnings, or the other way round." },
} as const;

export const DOUBTS: Record<string, { name: string; means: string }> = {
  "left range": { name: "A range in a sentence was not read", means: "The sentence looks like an outlook, but no rule fits how it is written." },
  "left single": { name: "A single number in a sentence was not read", means: "Such as “sales of about $5 billion”, with no low and high." },
  "left row": { name: "A table row was not read", means: "A row under an outlook heading holds a range that no rule took." },
  "left slide": { name: "Text from a slide was not read", means: "Slides come out as one long run of words, without rows or columns." },
  "growth range not read": { name: "A growth range was not read", means: "Such as “up 4% to 10%”. The parser cannot tell what is growing." },
  "growth not read": { name: "Growth beside a read figure was not read", means: "The dollar figure was read, the percentage in the same sentence was not." },
  "growth range below zero not read": { name: "A growth range that starts below zero was not read", means: "Such as “(2)% to 1%”." },
  "per share row": { name: "An earnings per share row was not read", means: "The row holds a range, but not in a layout the rules know." },
  "low and high row": { name: "Low and high are in separate columns", means: "The rules may not know which two cells belong together." },
  "several ranges in the row": { name: "Several ranges in one table row", means: "Often the old outlook beside the new one, or a quarter beside a year." },
  "single percentage": { name: "Only one percentage was given", means: "It can be an outlook, or growth that has already happened." },
  "single figure in a table": { name: "Only one number in a table row", means: "It can be an outlook, or a past result." },
  "word beside the figure": { name: "A word beside the figure changes its meaning", means: "Such as “impact”, “previously”, “segment” or “currency”." },
  "two values": { name: "Two different values for the same thing", means: "Two places in the filing disagree, for example with and without a new accounting rule." },
  "same range, other period": { name: "The same range appears for two periods", means: "One of the two periods may be wrong." },
  "period already over": { name: "The period is already over", means: "The figure may be a result, not an outlook." },
  "far period": { name: "The period is far ahead", means: "It may be a long-term goal, or a misread year." },
  "period named by weeks": { name: "The period is named by weeks", means: "Such as “the 13 weeks ending May 3”." },
  "no reporting period": { name: "The reported quarter was not recognized", means: "Without it, “next quarter” cannot be placed." },
  "quarter against year": { name: "Quarter and year do not fit together", means: "The quarter is too large or too small a part of the year." },
  "both bases": { name: "Standard and adjusted earnings in one sentence", means: "Only one of the two was read." },
  "small sales figure": { name: "The sales figure is very small", means: "Millions may have been read as thousands." },
  "bare outlook line not read": { name: "A short outlook line was not read", means: "Such as “Total sales of approximately $86 billion”, with no verb." },
  "loss to profit range": { name: "The range goes from a loss to a profit", means: "The sign of the low end may be wrong." },
};

export const doubtName = (id: string) => DOUBTS[id]?.name ?? id;

export async function getOutlookData(): Promise<OutlookData> {
  return JSON.parse(await readFile(path.join(process.cwd(), "data", "outlooks", "filings.json"), "utf8")) as OutlookData;
}

export const filingUrl = (f: Filing) => `https://www.sec.gov/Archives/edgar/data/${f.cik}/${f.acc.replaceAll("-", "")}/${f.acc}-index.html`;

const BASIS = { gaap: "", adj: "adjusted ", total: "", organic: "organic " };
const plain = (n: number, digits: number) => n.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits === 2 && !Number.isInteger(n) ? 2 : 0 });

function amounts(unit: "usd" | "pct", low: number, high: number): string {
  if (unit === "pct") return low === high ? `${plain(low, 1)}%` : `${plain(low, 1)}% to ${plain(high, 1)}%`;
  const top = Math.max(Math.abs(low), Math.abs(high));
  const [by, word] = top >= 1e9 ? [1e9, " billion"] : top >= 1e6 ? [1e6, " million"] : [1, ""];
  const money = (n: number) => `${n < 0 ? "−" : ""}$${by === 1 ? Math.abs(n).toFixed(2) : plain(Math.abs(n) / by, by === 1e9 ? 3 : 1)}`;
  return low === high ? `${money(low)}${word}` : `${money(low)} to ${money(high)}${word}`;
}

/** "Adjusted earnings per share $2.15 to $2.35, Q1 of fiscal 2027" */
export function figureText([measure, basis, unit, period, low, high]: Figure): string {
  const name = `${BASIS[basis]}${measure === "eps" ? "earnings per share" : "sales"}${unit === "pct" ? " growth" : ""}`;
  const when = period.startsWith("FY") ? `fiscal ${period.slice(2)}` : period.replace(" ", " of fiscal ");
  return `${name[0].toUpperCase()}${name.slice(1)} ${amounts(unit, low, high)}, ${when}`;
}
