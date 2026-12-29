import { after, NextResponse } from "next/server";
import { firstHours } from "@/lib/chart-rules/first-hour";
import { groupFor } from "@/lib/chart-rules/group";
import { SHOWN } from "@/lib/chart-rules/stories";
import { getFilings } from "@/lib/filings";
import { keep, newestFigures } from "@/lib/newest-figures";
import { getFeatures } from "@/lib/features";
import { hasNewsAi, judgedOf, judgeNews } from "@/lib/news-ai/judge";
import { getDaily, getPast } from "@/lib/prices";
import { newsAround, newsOf } from "@/lib/stock-news";
import { createClient } from "@/lib/supabase/server";
import { fetchCompanyNews, fetchEconomic, fetchFives, fetchIndustry, type EconDay, fetchReportsOf, TICKER_RE, TtlCache, type Report } from "@/lib/yahoo";

// What stands behind "What this means for you" on /charts: the fund of its industry, its newest filings
// and headlines with their time, its last earnings report and its plain figures. A part that could not be
// loaded is named in `failed`, so the page can say so instead of saying that there is none.

const industries = new TtlCache<Awaited<ReturnType<typeof fetchIndustry>>>(24 * 60 * 60_000), news = new TtlCache<Awaited<ReturnType<typeof fetchCompanyNews>>>(10 * 60_000);
const reports = new TtlCache<Report | null>(60 * 60_000), economic = new TtlCache<EconDay[]>(60 * 60_000), fives = new TtlCache<{ t: number; c: number }[]>(10 * 60_000);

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
  const prices = getDaily(sym);
  const [industry, own, news50, report, filings, econ, daily, past, features] = await Promise.all([
    part("industry", keep(industries, sym, () => fetchIndustry(sym))),
    company,
    part("headlines", keep(news, sym, async () => fetchCompanyNews(sym, (await prices).name))),
    part("report", keep(reports, sym, () => lastReport(sym))),
    part("filings", company.then(async (c) => (c ? (await getFilings(c.cik)).filings : null))),
    keep(economic, "past", () => fetchEconomic(day(12), day(0))).catch(() => []),
    prices.catch(() => null),
    getPast(sym).catch(() => null),
    getFeatures(),
  ]);
  // what came out on the days before, as Yahoo's list may go back only hours
  const kept = daily && (await newsOf(sym, daily.name, daily.rows.map((r) => ({ t: r[0], c: r[4] })), news50).catch(() => null));
  if (kept?.save) after(() => kept.save!().catch(() => {}));
  const group = industry && groupFor(industry.sector, industry.industry), near = daily && (await newsAround(group?.fund ?? null, daily.rows.map((r) => r[0]), news50?.all ?? []).catch(() => null));
  if (near?.save) after(() => near.save!().catch(() => {}));
  // what the AI said about its news, once the switch in Admin is on. What came out since is judged after answering
  const judged = features.news_ai ? (await judgedOf([sym]).catch(() => null))?.get(sym) ?? null : null;
  if (features.news_ai && hasNewsAi() && news50 && (!judged || Date.parse(judged.until) < Date.now() - 30 * 60_000)) after(() => judgeNews([{ symbol: sym, name: news50.name || sym, all: news50.all, reach: news50.reach }], Date.now() + 25_000).catch(() => {}));
  // five-minute prices, only when it told the SEC something in the last weeks
  const told = filings?.filter((f) => !f.routine && f.at > Date.now() / 1000 - 20 * 86_400) ?? [], [bars, spy, fund] = told.length ? await Promise.all([sym, "SPY", ...(group ? [group.fund] : [])].map((s) => keep(fives, s, () => fetchFives(s)).catch(() => null))) : [];
  return NextResponse.json({
    industry: industry?.industry || industry?.sector || null, group,
    cik: own?.cik ?? null, figures: own?.figures ?? null, /** a report that came out after our file was made */ newer: own?.newer ?? null, report,
    /** null when we do not follow the company's filings */ filings,
    /** what is worth knowing of its news, today's and the days' before */ events: kept?.events ?? [], /** from when on we have seen its headlines without a gap */ seen: kept?.seen ?? null, econ,
    /** its news, as the AI judged it */ judged: judged && { since: Date.parse(judged.since) / 1000, events: judged.events },
    /** in the news about the whole market and its industry */ around: near?.around ?? null, /** how the price stood an hour after a filing, by its address */ hours: bars ? firstHours(told, kept?.events.filter((e) => e.weight >= SHOWN) ?? [], bars, fund ?? null, spy) : {}, /** dividend days of the last two weeks */ paid: past?.dividends.filter(([d]) => d >= day(14)).map(([d, amount]) => ({ day: d, amount })) ?? [], failed,
  }, { headers: { "cache-control": "private, no-store" } });
}
