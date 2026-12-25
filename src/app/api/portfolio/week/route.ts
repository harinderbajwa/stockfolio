import { planBack, planHits, readWeek } from "@/lib/alerts/week";
import { renderWeek } from "@/lib/alerts/week-email";
import { getCurrentUser } from "@/lib/auth";
import { siteUrl } from "@/lib/env";
import { DEFAULT_ROLE } from "@/lib/hold";
import { loadHoldings } from "@/lib/holdings";
import { createClient } from "@/lib/supabase/server";

// The weekly email as it would look right now, for the signed-in member. Nothing is sent.

export const maxDuration = 60;

const page = (body: string, status = 200) => new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" } });
const say = (words: string, status?: number) => page(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Weekly email</title><p style="font:16px/1.5 sans-serif;margin:32px">${words}</p></html>`, status);

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return say("Sign in first.", 401);
  const db = await createClient(), { holdings, failed } = await loadHoldings(db);
  if (failed) return say("Could not load your stocks. Reload the page to try again.", 502);
  try {
    const week = await readWeek(holdings, user.holdFor ?? DEFAULT_ROLE, { plans: await planHits(db, user.id, new Date()), back: await planBack(db, user.id, new Date()) }), manage = `${siteUrl()}/account#weekly`;
    if (!week) return say('We have no stocks to write about yet. <a href="/portfolio">Add what you own</a> first.');
    return page(renderWeek(week, { site: siteUrl(), manageUrl: manage, unsubscribeUrl: manage }).html);
  } catch {
    return say("Could not load prices. Reload the page to try again.", 502);
  }
}
