import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";

// The company rating, for /charts. data/company-rating/ratings.json is made outside the app by the data service
// (`python3 -m rating.app`, see data-service/rating/README.md). It holds no prices, because the repository is public.

/** [place from 0 to 100 among comparable companies, value, group, companies with a value] or [null, ..., why there is none] */
type StoredRatio = [place: number, value: number | null, group: number, companies: number] | [null, null, null, null, why: string];
type Stored = {
  kind: string; filed: string; end: string;
  missing?: string[];
  letter?: string; place?: number; score?: number; coverage?: number; industry?: string;
  /** banks, insurers and property trusts, instead of a letter: where it stands among its own kind, and the places of its parts */ group?: "top" | "middle" | "bottom"; parts?: Record<string, number | null>;
  factors?: (number | null)[]; ratios?: StoredRatio[]; warnings?: string[]; other_methods?: string[];
  /** plain figures in dollars, in the order of FIGURES; left out when we could read none */ figures?: (number | null)[];
  /** the ticker its number of shares belongs to */ main?: string;
  range?: string[]; before?: string; normal_margins?: string; balance_sheet?: string[];
};
type RatingFile = {
  as_of: string; model: string;
  factors: Record<string, string[]>; groups: string[]; symbols: Record<string, string>; companies: Record<string, Stored>;
};
/** The same order as FIGURES in data-service/rating/app.py. Sales and profit are of the last four quarters together. */
const FIGURES = ["shares", "sales", "salesBefore", "profit", "cash", "debt", "quarter", "quarterBefore", "bought"] as const;
export type CompanyFigures = Record<(typeof FIGURES)[number], number | null> & { /** an ordinary company: not a bank, insurer, property trust or drug developer without profits */ usual: boolean; /** a bank, insurer or lender, where cash and debt are its trade and say little by themselves */ lender: boolean; /** last day the figures cover */ end: string; filed: string; /** the day the shares were counted for */ asOf: string; /** set when the debt is from the report before: the last day that one covers */ debtEnd?: string };
export type RatioRow = { name: string; place: number | null; value: number | null; group: string | null; companies: number | null; why: string | null };
export type CompanyRating = Omit<Stored, "factors" | "ratios" | "figures" | "main"> & {
  cik: string; asOf: string; model: string;
  factors?: { name: string; score: number | null; ratios: RatioRow[] }[];
};

let file: Promise<RatingFile> | null = null;
const load = () => (file ??= readFile(path.join(process.cwd(), "data", "company-rating", "ratings.json"), "utf8").then((t) => JSON.parse(t) as RatingFile)
  .catch((e) => { file = null; throw e; }));

/** What we know about the company behind a ticker, or null when it is not in our list. */
export async function getCompanyRating(symbol: string): Promise<CompanyRating | null> {
  const f = await load();
  const cik = Object.hasOwn(f.symbols, symbol) ? f.symbols[symbol] : null;
  if (!cik) return null;
  const { factors, ratios, ...rest } = f.companies[cik];
  delete rest.figures; delete rest.main; // getCompanyFigures gives these
  let at = 0;
  return {
    ...rest, cik, asOf: f.as_of, model: f.model,
    factors: factors && ratios && Object.entries(f.factors).map(([name, names], i) => ({
      name, score: factors[i],
      ratios: names.map((n) => {
        const [place, value, group, companies, why] = ratios[at++];
        return { name: n, place, value, group: group === null ? null : f.groups[group], companies, why: why ?? null };
      }),
    })),
  };
}

/**
 * A company's number at the SEC and its plain figures. Null when it is not in our list. The number of shares
 * is left out for a second kind of share, because it would give a wrong market value.
 */
export async function getCompanyFigures(symbol: string): Promise<{ cik: string; figures: CompanyFigures | null } | null> {
  const f = await load();
  const cik = Object.hasOwn(f.symbols, symbol) ? f.symbols[symbol] : null;
  if (!cik) return null;
  const { figures, main, end, filed, kind } = f.companies[cik];
  if (!figures) return { cik, figures: null };
  const named = Object.fromEntries(FIGURES.map((n, i) => [n, figures[i] ?? null])) as Record<(typeof FIGURES)[number], number | null>;
  return { cik, figures: { ...named, shares: main === symbol ? named.shares : null, usual: kind === "standard", lender: ["bank", "insurer", "otherfin"].includes(kind), end, filed, asOf: f.as_of } };
}
