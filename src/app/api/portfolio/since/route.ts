import { NextResponse, type NextRequest } from "next/server";
import { renderChanges } from "@/lib/alerts/change-email";
import { getCurrentUser } from "@/lib/auth";
import { readBriefing } from "@/lib/briefing";
import { siteUrl } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

// What changed in the member's stocks since their last visit. A POST, because it also notes this visit. A GET shows
// the morning email as it would look for the last 7 days, and sends and notes nothing.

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

const page = (body: string, status = 200) => new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" } });
const say = (words: string, status?: number) => page(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Example email</title><p style="font:16px/1.5 sans-serif;margin:32px">${words}</p></html>`, status);

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return say("Sign in first.", 401);
  try {
    const { briefing } = await readBriefing(await createClient(), user.id, { days: 7 }), manage = `${siteUrl()}/account#changes`;
    if (!briefing) return say('We have no stocks to write about yet. <a href="/portfolio">Add what you own</a> first.');
    if (!briefing.changed.length) return say("Nothing important changed in your stocks in the last 7 days, so no email would have gone out.");
    return page(renderChanges(briefing, { site: siteUrl(), manageUrl: manage, unsubscribeUrl: manage }).html);
  } catch {
    return say("Could not check your stocks. Reload the page to try again.", 502);
  }
}
