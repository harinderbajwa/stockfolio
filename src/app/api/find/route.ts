import { NextResponse, type NextRequest } from "next/server";
import { EVERY } from "@/lib/chart-rules/find.js";
import { getFoundScore } from "@/lib/find";
import { createClient } from "@/lib/supabase/server";

// How the earlier lists with these answers did: /api/find?want=5. The same for everyone.
export async function GET(req: NextRequest) {
  const { data } = await (await createClient()).auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const want = Number(req.nextUrl.searchParams.get("want"));
  if (!Number.isInteger(want) || want < 1 || want > EVERY) return NextResponse.json({ error: "Pick a question." }, { status: 400 });
  return NextResponse.json(await getFoundScore(want), { headers: { "cache-control": "private, max-age=600" } });
}
