import "server-only";
import { filingWords } from "@/lib/chart-rules/timing";
import { TtlCache } from "@/lib/yahoo";

// A company's newest reports and announcements at the SEC, with the minute each one came out.

export type Filing = { words: string; url: string; /** seconds since 1970 */ at: number };
const filings = new TtlCache<Filing[]>(10 * 60_000);
const DAYS = 130; // as far back as the last earnings report can be

/** Filings of the last weeks that say something to an owner, newest first. `cik` is the company's number at the SEC. */
export async function getFilings(cik: string): Promise<Filing[]> {
  const hit = filings.get(cik);
  if (hit) return hit;
  try {
    const r = await fetch(`https://data.sec.gov/submissions/CIK${cik.padStart(10, "0")}.json`, { headers: { "user-agent": "Stockfolio" }, cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`upstream ${r.status}`);
    const f = (await r.json())?.filings?.recent;
    if (!Array.isArray(f?.form)) throw new Error("no filings");
    const since = Date.now() / 1000 - DAYS * 86_400, out: Filing[] = [];
    f.form.forEach((form: string, i: number) => {
      const at = Date.parse(f.acceptanceDateTime[i]) / 1000, words = at >= since ? filingWords(form, String(f.items[i] ?? "")) : null;
      if (words) out.push({ words, at, url: `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${String(f.accessionNumber[i]).replace(/-/g, "")}/${encodeURIComponent(f.primaryDocument[i])}` });
    });
    out.sort((a, b) => b.at - a.at);
    filings.set(cik, out);
    return out;
  } catch (e) {
    const old = filings.get(cik, true);
    if (old) return old;
    throw e;
  }
}
