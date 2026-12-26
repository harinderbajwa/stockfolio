import "server-only";
import { filingWords, isRoutine } from "@/lib/chart-rules/timing";
import { TtlCache } from "@/lib/yahoo";

// A company's newest reports and announcements at the SEC, with the minute each one came out.

/** A yearly or quarterly report. */
export type Report10 = { /** last day it covers */ end: string; filed: string; accession: string; url: string };
export type Filing = { words: string; url: string; /** seconds since 1970 */ at: number; /** a director or top manager changed */ boss: boolean; /** earnings results */ results: boolean; /** says little by itself, such as a vote or a report whose results were already out */ routine: boolean };
const filings = new TtlCache<{ filings: Filing[]; report: Report10 | null }>(10 * 60_000);
const DAYS = 130; // as far back as the last earnings report can be

/** Filings of the last weeks that say something to an owner, newest first, and the newest yearly or quarterly report. `cik` is the company's number at the SEC. */
export async function getFilings(cik: string): Promise<{ filings: Filing[]; report: Report10 | null }> {
  const hit = filings.get(cik);
  if (hit) return hit;
  try {
    const r = await fetch(`https://data.sec.gov/submissions/CIK${cik.padStart(10, "0")}.json`, { headers: { "user-agent": "Stockfolio" }, cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`upstream ${r.status}`);
    const f = (await r.json())?.filings?.recent;
    if (!Array.isArray(f?.form)) throw new Error("no filings");
    const since = Date.now() / 1000 - DAYS * 86_400, out: Filing[] = [];
    const link = (i: number) => `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${String(f.accessionNumber[i]).replace(/-/g, "")}/${encodeURIComponent(f.primaryDocument[i])}`;
    let report: Report10 | null = null;
    f.form.forEach((form: string, i: number) => {
      const at = Date.parse(f.acceptanceDateTime[i]) / 1000, words = at >= since ? filingWords(form, String(f.items[i] ?? "")) : null;
      const about = String(f.items[i] ?? "").split(",").map((x) => x.trim());
      if (words) out.push({ words, at, url: link(i), boss: about.includes("5.02"), results: about.includes("2.02"), routine: isRoutine(form, String(f.items[i] ?? "")) });
      if ((form === "10-K" || form === "10-Q") && f.reportDate[i] > (report?.end ?? "")) report = { end: f.reportDate[i], filed: f.filingDate[i], accession: f.accessionNumber[i], url: link(i) };
    });
    out.sort((a, b) => b.at - a.at);
    const found = { filings: out, report };
    filings.set(cik, found);
    return found;
  } catch (e) {
    const old = filings.get(cik, true);
    if (old) return old;
    throw e;
  }
}

const readFacts = async (cik: string) => {
  const r = await fetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik.padStart(10, "0")}.json`, { headers: { "user-agent": "Stockfolio" }, cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`upstream ${r.status}`);
  return r.text();
};
/** Every figure the company reported to the SEC, a few megabytes. Null when the report is not in there yet. */
export async function getFacts(cik: string, accession: string): Promise<unknown> {
  const text = await readFacts(cik);
  return text.includes(accession) ? JSON.parse(text).facts : null;
}
/** The same, whatever the newest report in there is. */
export const getAllFacts = async (cik: string): Promise<unknown> => JSON.parse(await readFacts(cik)).facts;
