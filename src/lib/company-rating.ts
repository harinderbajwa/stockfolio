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
  factors?: (number | null)[]; ratios?: StoredRatio[]; warnings?: string[]; other_methods?: string[];
  range?: string[]; before?: string; normal_margins?: string; balance_sheet?: string[];
};
type RatingFile = {
  as_of: string; model: string;
  factors: Record<string, string[]>; groups: string[]; symbols: Record<string, string>; companies: Record<string, Stored>;
};
export type RatioRow = { name: string; place: number | null; value: number | null; group: string | null; companies: number | null; why: string | null };
export type CompanyRating = Omit<Stored, "factors" | "ratios"> & {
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
