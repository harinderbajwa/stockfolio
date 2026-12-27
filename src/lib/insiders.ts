import "server-only";
import { unstable_cache } from "next/cache";
import { LOOK_BACK, once, readForm4 } from "@/lib/chart-rules/insiders";
import { getCompanyFigures } from "@/lib/company-rating";
import { addDays, nyToday } from "@/lib/events";
import { TtlCache } from "@/lib/yahoo";

// What a company's directors and top managers bought of its shares, read from their reports at the SEC.
// www.sec.gov answers automated readers only when they give a contact, SEC_CONTACT. It is sent nowhere else.

export type Insiders = { /** the first day we looked at */ since: string; purchases: ReturnType<typeof readForm4>; /** all these reports, at the SEC */ url: string };

const MOST = 80; // reports to read; with more than that, `since` moves closer
const GAP = 125; // milliseconds between requests: the SEC allows ten a second
let next = 0;
async function turn() {
  const at = Math.max(Date.now(), next);
  next = at + GAP;
  await new Promise((r) => setTimeout(r, at - Date.now()));
}

/** A report never changes, so what it said is kept for good, for all members. */
const purchasesIn = (cik: string, accession: string, file: string) => unstable_cache(async () => {
  await turn();
  const r = await fetch(`https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replaceAll("-", "")}/${encodeURIComponent(file)}`,
    { headers: { "user-agent": `Stockfolio ${process.env.SEC_CONTACT}` }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`upstream ${r.status}`);
  const xml = await r.text();
  if (!xml.includes("<ownershipDocument>")) throw new Error("not a report we can read");
  return readForm4(xml);
}, ["form4-v1", accession])();

const answers = new TtlCache<Insiders>(30 * 60_000, 500), asking = new Map<string, Promise<Insiders>>();

async function look(cik: string): Promise<Insiders> {
  const r = await fetch(`https://data.sec.gov/submissions/CIK${cik.padStart(10, "0")}.json`, { headers: { "user-agent": "Stockfolio" }, cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`upstream ${r.status}`);
  const f = (await r.json())?.filings?.recent;
  if (!Array.isArray(f?.form)) throw new Error("no filings");
  const from = addDays(nyToday(), -LOOK_BACK), all: { filed: string; accession: string; file: string }[] = [];
  f.form.forEach((form: string, i: number) => {
    // "xslF345X05/form4.xml" is the page people read. Without its first part it is the report itself.
    if ((form === "4" || form === "4/A") && f.filingDate[i] >= from) all.push({ filed: f.filingDate[i], accession: f.accessionNumber[i], file: String(f.primaryDocument[i]).split("/").at(-1)! });
  });
  all.sort((a, b) => b.filed.localeCompare(a.filed));
  const read = all.slice(0, MOST), found = await Promise.all(read.map((x) => purchasesIn(cik, x.accession, x.file)));
  return {
    since: all.length > MOST ? read.at(-1)!.filed : from, purchases: once(found.flat()),
    url: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik.padStart(10, "0")}&type=4&owner=only&count=40`,
  };
}

/** Null for a stock whose number at the SEC we don't know, and as long as SEC_CONTACT is not set. */
export async function getInsiders(symbol: string): Promise<Insiders | null> {
  const cik = process.env.SEC_CONTACT ? (await getCompanyFigures(symbol))?.cik : null;
  if (!cik) return null;
  const hit = answers.get(cik);
  if (hit) return hit;
  let job = asking.get(cik);
  if (!job) {
    job = look(cik).then((got) => { answers.set(cik, got); return got; }).finally(() => { asking.delete(cik); });
    asking.set(cik, job);
  }
  return job;
}
