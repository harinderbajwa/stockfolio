import { NextResponse, type NextRequest } from "next/server";
import { answerOf } from "@/lib/assistant/answers";
import { getCurrentUser } from "@/lib/auth";
import { getFeatures } from "@/lib/features";
import { createClient } from "@/lib/supabase/server";

// One question to the portfolio assistant. No AI, and nothing leaves the app: it is sorted by fixed rules and answered
// from the member's own records. A POST, so the question does not end up in an address or a log. It is not saved.

export const maxDuration = 60;
const json = (a: unknown, status = 200) => NextResponse.json(a, { status, headers: { "cache-control": "private, no-store" } });

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Sign in first." }, 401);
  if (!user.agreed || !(await getFeatures()).member_plans) return json({ error: "Not available." }, 403);
  const body = await req.json().catch(() => null) as { q?: unknown } | null, q = typeof body?.q === "string" ? body.q.trim() : "";
  if (!q || q.length > 300) return json({ error: "Ask a question of at most 300 characters." }, 400);
  try {
    // whose records it reads comes from the session, never from the request
    return json(await answerOf({ db: await createClient(), userId: user.id }, q));
  } catch (e) {
    console.error("Portfolio assistant:", e instanceof Error ? e.message : "unknown error"); // never the question
    return json({ error: "We could not work that out right now. Try again in a minute." }, 502);
  }
}
