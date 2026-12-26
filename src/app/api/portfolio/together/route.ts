import { NextResponse, type NextRequest } from "next/server";
import { LIKE_FUNDS, likeWhat, moveTogether } from "@/lib/chart-rules/together";
import type { Together } from "@/lib/portfolio";
import { getDaily } from "@/lib/prices";
import { createClient } from "@/lib/supabase/server";
import { TICKER_RE } from "@/lib/yahoo";

// Which holdings moved together over the past year: /api/portfolio/together?s=AAPL,MSFT. How much money is
// in each stays in the browser. Answers null when the market's own prices are too short.

export const maxDuration = 60;
const MAX = 40, AT_ONCE = 8;

const candles = async (s: string) => ({ s, daily: (await getDaily(s)).rows.map((r) => ({ t: r[0], c: r[4] })) });

async function all(symbols: string[]) {
  const out: { s: string; daily: { t: string; c: number }[] }[] = [];
  for (let i = 0; i < symbols.length; i += AT_ONCE) out.push(...await Promise.all(symbols.slice(i, i + AT_ONCE).map((s) => candles(s).catch(() => ({ s, daily: [] })))));
  return out;
}

export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "Sign in to see this." }, { status: 401 });
  const asked = [...new Set((req.nextUrl.searchParams.get("s") ?? "").split(","))];
  if (asked.length > MAX || asked.some((s) => !TICKER_RE.test(s))) return NextResponse.json({ error: "Unknown stocks." }, { status: 400 });

  try {
    const market = (await candles("SPY")).daily, got = moveTogether(await all(asked), market);
    const funds = got?.groups.length ? await all(LIKE_FUNDS) : [];
    const answer: Together | null = got && {
      groups: got.groups.map((g) => ({ in: g.in, like: likeWhat(g.moves, funds, got.days, got.spy) })),
      alone: got.alone, market: got.market, left: got.left,
    };
    return NextResponse.json(answer, { headers: { "cache-control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not load prices." }, { status: 502 });
  }
}
