import { NextResponse, type NextRequest } from "next/server";
import { getPayers } from "@/lib/dividends";
import { createClient } from "@/lib/supabase/server";
import { TICKER_RE } from "@/lib/yahoo";

// What stocks pay: /api/dividends?s=KO,PEP. How many shares somebody has stays in the browser.
export const maxDuration = 60;
const MAX = 60;

export async function GET(req: NextRequest) {
  const { data } = await (await createClient()).auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const asked = [...new Set((req.nextUrl.searchParams.get("s") ?? "").split(","))].sort();
  if (asked.length > MAX || asked.some((s) => !TICKER_RE.test(s))) return NextResponse.json({ error: "Unknown stocks." }, { status: 400 });
  return NextResponse.json(await getPayers(asked), { headers: { "cache-control": "private, no-store" } });
}
