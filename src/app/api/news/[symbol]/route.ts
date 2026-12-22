import { NextResponse } from "next/server";
import { emailConfigured } from "@/lib/alerts/email";
import { getDaily } from "@/lib/prices";
import { createClient } from "@/lib/supabase/server";
import { fetchEarnings, fetchNews, TICKER_RE, TtlCache, type Headline } from "@/lib/yahoo";

// Headlines and earnings dates for "Help me decide" on the chart page. Each part is null when
// Yahoo could not be reached, so the page can say so and still show the rest. Also says whether
// price emails work here, and whether they go out within minutes (`prompt`) or once a day.

const news = new TtlCache<Headline[]>(15 * 60_000);
const earnings = new TtlCache<string[]>(12 * 60 * 60_000);

/** From the cache, else fetched; an old answer if that fails, else null. */
async function keep<T>(cache: TtlCache<T>, sym: string, get: () => Promise<T>): Promise<T | null> {
  const hit = cache.get(sym);
  if (hit !== undefined) return hit;
  try {
    const got = await get();
    cache.set(sym, got);
    return got;
  } catch {
    return cache.get(sym, true) ?? null;
  }
}

export async function GET(_req: Request, ctx: RouteContext<"/api/news/[symbol]">) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "Sign in to see news." }, { status: 401 });
  const sym = (await ctx.params).symbol.toUpperCase();
  if (!TICKER_RE.test(sym)) return NextResponse.json({ error: "Unknown ticker." }, { status: 404 });

  const [headlines, dates, minutely] = await Promise.all([
    keep(news, sym, async () => fetchNews(sym, (await getDaily(sym)).name)),
    keep(earnings, sym, () => fetchEarnings(sym)),
    supabase.rpc("alerts_every_minute"), // made by supabase/alerts-schedule.sql; an error means it has not been run
  ]);
  return NextResponse.json({ news: headlines, earnings: dates, email: emailConfigured(), prompt: minutely.data === true }, { headers: { "cache-control": "private, no-store" } });
}
