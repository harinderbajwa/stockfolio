import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { readBriefing } from "@/lib/briefing";
import { createClient } from "@/lib/supabase/server";

// What changed in the member's stocks since their last visit. A POST, because it also notes this visit.

export const maxDuration = 60;
const DAYS = [7, 30];
const json = (a: unknown, status = 200) => NextResponse.json(a, { status, headers: { "cache-control": "private, no-store" } });

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Sign in first." }, 401);
  const days = DAYS.find((d) => String(d) === req.nextUrl.searchParams.get("days"));
  try {
    const db = await createClient(), { briefing, whole } = await readBriefing(db, user.id, { days });
    // When a part could not be loaded the visit is not noted, so what we missed still shows next time.
    if (briefing && whole && !days && !briefing.missing) await db.rpc("note_visit");
    return json({ briefing });
  } catch {
    return json({ error: "Could not check your stocks." }, 502);
  }
}
