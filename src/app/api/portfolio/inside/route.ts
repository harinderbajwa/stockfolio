import { NextResponse, type NextRequest } from "next/server";
import { getFundFile } from "@/lib/fund-file";
import { pickInside } from "@/lib/inside";
import { createClient } from "@/lib/supabase/server";
import { TICKER_RE } from "@/lib/yahoo";

// What the funds among these holdings hold themselves: /api/portfolio/inside?s=QQQ,NVDA. From each fund's own
// report to the SEC (data/fund-holdings.json). How much money is in each stays in the browser. Null without such a fund.

const MAX = 300;

export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "Sign in to see this." }, { status: 401 });
  const asked = [...new Set((req.nextUrl.searchParams.get("s") ?? "").split(","))];
  if (asked.length > MAX || asked.some((s) => !TICKER_RE.test(s))) return NextResponse.json({ error: "Unknown stocks." }, { status: 400 });
  try {
    return NextResponse.json(pickInside(await getFundFile(), asked), { headers: { "cache-control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not read the funds." }, { status: 500 });
  }
}
