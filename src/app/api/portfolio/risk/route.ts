import { NextResponse, type NextRequest } from "next/server";
import { readMix } from "@/lib/chart-rules/risk";
import type { MixRisk } from "@/lib/portfolio";
import { getDaily } from "@/lib/prices";
import { createClient } from "@/lib/supabase/server";
import { TICKER_RE } from "@/lib/yahoo";

// How rough a mix of stocks may get: /api/portfolio/risk?s=AAPL:40,MSFT:60, where the numbers are
// each stock's part of the money. Answers null when too little is known about them.

export const maxDuration = 60;
const MAX = 40, AT_ONCE = 8;

const candles = async (s: string) => (await getDaily(s)).rows.map((r) => ({ t: r[0], c: r[4] }));

export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "Sign in to see this." }, { status: 401 });
  const asked = (req.nextUrl.searchParams.get("s") ?? "").split(",").map((x) => x.split(":")).map(([s, n]) => ({ s, part: Number(n) }));
  if (asked.length > MAX || asked.some((x) => !TICKER_RE.test(x.s) || !(x.part > 0 && x.part <= 100))) return NextResponse.json({ error: "Unknown stocks." }, { status: 400 });

  try {
    const market = await candles("SPY"), stocks: { s: string; part: number; daily: { t: string; c: number }[] }[] = [];
    for (let i = 0; i < asked.length; i += AT_ONCE)
      stocks.push(...await Promise.all(asked.slice(i, i + AT_ONCE).map(async (x) => ({ ...x, daily: await candles(x.s).catch(() => []) }))));
    const risk: MixRisk | null = readMix(stocks, market);
    return NextResponse.json(risk, { headers: { "cache-control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not load prices." }, { status: 502 });
  }
}
