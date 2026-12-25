import "server-only";
import { newerFigures } from "@/lib/chart-rules/newer";
import { getCompanyFigures, type CompanyFigures } from "@/lib/company-rating";
import { getFacts, getFilings, type Report10 } from "@/lib/filings";
import { splitsSince, TtlCache } from "@/lib/yahoo";

// A company's plain figures, from its newest report. Shared by /charts and the job that checks members' plans.

const splits = new TtlCache<number>(12 * 60 * 60_000), newer = new TtlCache<CompanyFigures | null>(24 * 60 * 60_000);

/** From the cache, else fetched; an old answer if that fails. */
export async function keep<T>(cache: TtlCache<T>, key: string, get: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  try {
    const got = await get();
    cache.set(key, got);
    return got;
  } catch (e) {
    const old = cache.get(key, true);
    if (old !== undefined) return old;
    throw e;
  }
}

/**
 * Our file is made once a month. When the company has filed a report since, its figures are read from the SEC at once. `newer` is
 * that report, and `read` whether we could read it: if not, the figures are still those of the report before.
 */
async function withNewest(found: { cik: string; figures: CompanyFigures | null }, report: Report10 | null) {
  const old = found.figures;
  // 20 days, because the SEC's own date for a period can be some days off
  if (!old || !report || Date.parse(report.end) - Date.parse(old.end) < 20 * 86_400_000) return { ...found, newer: null };
  let read = newer.get(report.accession);
  if (read === undefined) {
    const facts = await getFacts(found.cik, report.accession).catch(() => null);
    const now = facts ? newerFigures(facts, old.lender ? { ...old, sales: null } : old, report) : null; // a lender's sales are put together from several lines
    read = now && { ...old, ...now, shares: now.shares ?? old.shares, asOf: now.shares ? report.filed : old.asOf, debtEnd: old.end, end: report.end, filed: report.filed };
    if (facts) newer.set(report.accession, read); // else ask again next time: the SEC adds the figures some time after the report
  }
  return { cik: found.cik, figures: read ?? old, newer: { end: report.end, filed: report.filed, url: report.url, read: !!read } };
}
/** The company's number at the SEC, its newest figures, and the report they are from when our file is older. Null when it is not in our list. */
export async function newestFigures(sym: string) {
  const own = await getCompanyFigures(sym);
  if (!own) return null;
  const found = await withNewest(own, (await getFilings(own.cik).catch(() => null))?.report ?? null);
  if (!found.figures?.shares) return found;
  // a split since the shares were counted would make the market value wrong, so without an answer there is none
  const times = await keep(splits, sym, () => splitsSince(sym, new Date(found.figures!.asOf))).catch(() => null);
  return { ...found, figures: { ...found.figures, shares: times === null ? null : found.figures.shares * times } };
}
