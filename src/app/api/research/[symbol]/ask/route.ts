import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getFeatures } from "@/lib/features";
import { askResearch, hasKey } from "@/lib/research-ai/ask";
import { MAX_QUESTION } from "@/lib/research-ai/rules.mjs";
import { createAdminClient } from "@/lib/supabase/admin";
import { TICKER_RE } from "@/lib/yahoo";

// One question to the Research AI about one stock. Who asks is used here to let them in and to count, and goes no
// further: askResearch gets the stock and the question. A POST, so the question is in no address or log.

export const maxDuration = 60;
const json = (a: unknown, status = 200) => NextResponse.json(a, { status, headers: { "cache-control": "private, no-store" } });

/** Uses of the AI in a day: for one member, and for everyone together, which caps the bill. */
const EACH = 20, ALL = 200;

export async function POST(req: NextRequest, ctx: RouteContext<"/api/research/[symbol]/ask">) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Sign in first." }, 401);
  if (!user.agreed || !hasKey() || !(await getFeatures()).research_ai) return json({ error: "Not available." }, 403);
  const symbol = (await ctx.params).symbol.toUpperCase(), body = await req.json().catch(() => null) as { q?: unknown } | null, q = typeof body?.q === "string" ? body.q.trim() : "";
  if (!TICKER_RE.test(symbol)) return json({ error: "Unknown stock." }, 404);
  if (!q || q.length > MAX_QUESTION) return json({ error: `Ask a question of at most ${MAX_QUESTION} characters.` }, 400);
  const take = async () => {
    const { data, error } = await createAdminClient().rpc("research_ai_take", { member: user.id, each: EACH, everyone: ALL });
    if (error) throw new Error(`limit: ${error.message}`);
    return data === true;
  };
  try {
    const got = await askResearch(symbol, q, take);
    if (!("failed" in got)) return json(got);
    if (got.failed === "no-record") return json({ error: `We have no saved research on ${symbol} yet.` }, 404);
    if (got.failed === "limit") return json({ error: "That was the last question for today. Try again tomorrow." }, 429);
    return json({ error: "We have no answer that passed our checks. Try other words, or one of the examples." }, 502);
  } catch (e) {
    console.error("Research AI:", e instanceof Error ? e.message : "unknown error"); // never the question
    return json({ error: "We could not answer that right now. Try again in a minute." }, 502);
  }
}
