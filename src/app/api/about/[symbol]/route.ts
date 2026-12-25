import { NextResponse } from "next/server";
import { groupFor } from "@/lib/chart-rules/group";
import { getFilings } from "@/lib/filings";
import { keep, newestFigures } from "@/lib/newest-figures";
import { getDaily } from "@/lib/prices";
import { createClient } from "@/lib/supabase/server";
import { fetchCompanyNews, fetchIndustry, fetchReportsOf, TICKER_RE, TtlCache, type Report } from "@/lib/yahoo";

// What stands behind "What this means for you" on /charts: the fund of its industry, its newest filings
// and headlines with their time, its last earnings report and its plain figures. A part that could not be
// loaded is named in `failed`, so the page can say so instead of saying that there is none.

const industries = new TtlCache<Awaited<ReturnType<typeof fetchIndustry>>>(24 * 60 * 60_000), news = new TtlCache<Awaited<ReturnType<typeof fetchCompanyNews>>>(10 * 60_000);
const reports = new TtlCache<Report | null>(60 * 60_000);

const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
/** The newest report that has a result. Older than about four months it no longer says what is new. */
const lastReport = async (sym: string) => (await fetchReportsOf([sym], day(120), day(0))).findLast((r) => r.actual !== null) ?? null;

export async function GET(_req: Request, ctx: RouteContext<"/api/about/[symbol]">) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "Sign in to see this." }, { status: 401 });
  const sym = (await ctx.params).symbol.toUpperCase();
  if (!TICKER_RE.test(sym)) return NextResponse.json({ error: "Unknown ticker." }, { status: 404 });

  const failed: string[] = [];
  const part = <T,>(name: string, get: Promise<T>) => get.catch(() => { failed.push(name); return null; });
  const company = part("figures", newestFigures(sym));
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
