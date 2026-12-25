import { NextResponse } from "next/server";
import { groupFor } from "@/lib/chart-rules/group";
import { newerFigures } from "@/lib/chart-rules/newer";
import { getCompanyFigures, type CompanyFigures } from "@/lib/company-rating";
import { getFacts, getFilings, type Report10 } from "@/lib/filings";
import { getDaily } from "@/lib/prices";
import { createClient } from "@/lib/supabase/server";
import { fetchCompanyNews, fetchIndustry, fetchReportsOf, splitsSince, TICKER_RE, TtlCache, type Report } from "@/lib/yahoo";

// What stands behind "What this means for you" on /charts: the fund of its industry, its newest filings
// and headlines with their time, its last earnings report and its plain figures. A part that could not be
// loaded is named in `failed`, so the page can say so instead of saying that there is none.

const industries = new TtlCache<Awaited<ReturnType<typeof fetchIndustry>>>(24 * 60 * 60_000), news = new TtlCache<Awaited<ReturnType<typeof fetchCompanyNews>>>(10 * 60_000);
const reports = new TtlCache<Report | null>(60 * 60_000), splits = new TtlCache<number>(12 * 60 * 60_000);
const newer = new TtlCache<CompanyFigures | null>(24 * 60 * 60_000);

/** From the cache, else fetched; an old answer if that fails. */
async function keep<T>(cache: TtlCache<T>, key: string, get: () => Promise<T>): Promise<T> {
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

const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
/** The newest report that has a result. Older than about four months it no longer says what is new. */
const lastReport = async (sym: string) => (await fetchReportsOf([sym], day(120), day(0))).findLast((r) => r.actual !== null) ?? null;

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
async function figures(sym: string) {
  const own = await getCompanyFigures(sym);
  if (!own) return null;
  const found = await withNewest(own, (await getFilings(own.cik).catch(() => null))?.report ?? null);
  if (!found.figures?.shares) return found;
  // a split since the shares were counted would make the market value wrong, so without an answer there is none
  const times = await keep(splits, sym, () => splitsSince(sym, new Date(found.figures!.asOf))).catch(() => null);
  return { ...found, figures: { ...found.figures, shares: times === null ? null : found.figures.shares * times } };
}

export async function GET(_req: Request, ctx: RouteContext<"/api/about/[symbol]">) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "Sign in to see this." }, { status: 401 });
  const sym = (await ctx.params).symbol.toUpperCase();
  if (!TICKER_RE.test(sym)) return NextResponse.json({ error: "Unknown ticker." }, { status: 404 });

  const failed: string[] = [];
  const part = <T,>(name: string, get: Promise<T>) => get.catch(() => { failed.push(name); return null; });
  const company = part("figures", figures(sym));
  const [industry, own, headlines, report, filings] = await Promise.all([
    part("industry", keep(industries, sym, () => fetchIndustry(sym))),
    company,
    part("headlines", keep(news, sym, async () => fetchCompanyNews(sym, (await getDaily(sym)).name))),
    part("report", keep(reports, sym, () => lastReport(sym))),
    part("filings", company.then(async (c) => (c ? (await getFilings(c.cik)).filings : null))),
  ]);
  return NextResponse.json({
    industry: industry?.industry || industry?.sector || null, group: industry && groupFor(industry.sector, industry.industry),
    cik: own?.cik ?? null, figures: own?.figures ?? null, /** a report that came out after our file was made */ newer: own?.newer ?? null, report,
    /** null when we do not follow the company's filings */ filings,
    headlines: headlines?.items.slice(0, 40) ?? null, reach: headlines?.reach ?? null, failed,
  }, { headers: { "cache-control": "private, no-store" } });
}
