import "server-only";

import { readBriefing } from "@/lib/briefing";
import { siteUrl } from "@/lib/env";
import { getFeatures } from "@/lib/features";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasNews, renderChanges } from "./change-email";
import { sendMail } from "./email";
import { activeEmail } from "./prices";
import { nyClock } from "./rules";

// Sends "What changed" by email to those who asked for it, only when something important changed since the last
// email and since they last looked. Called by /api/cron/changes in the morning after each trading day.

type Row = { user_id: string; told_until: string; sent_at: string | null; unsubscribe_token: string };
export type ChangesReport = { waiting: number; sent: number; /** nothing new to tell */ quiet: number; /** a source was out of reach, so they are kept for the next run */ later: number; left: number; errors: string[] };

const AT_ONCE = 2, LONGEST = 7 * 86_400_000;

/** @param opts.last the last run of the morning: write with what there is, and say what could not be checked */
export async function runChanges(opts: { now?: Date; last?: boolean; seconds?: number } = {}): Promise<ChangesReport> {
  const began = Date.now(), budget = (opts.seconds ?? 240) * 1000, now = opts.now ?? new Date(), today = nyClock(now).date;
  const report: ChangesReport = { waiting: 0, sent: 0, quiet: 0, later: 0, left: 0, errors: [] };
  if (!(await getFeatures()).member_plans) return report; // the page it repeats is part of that version
  const db = createAdminClient(), rows: Row[] = [], site = siteUrl();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("change_emails").select("user_id, told_until, sent_at, unsubscribe_token").eq("enabled", true).order("told_until").order("user_id").range(from, from + 999);
    if (error) {
      if (["42P01", "PGRST205"].includes(error.code)) return report; // its migration has not been run
      throw new Error(`Could not read change emails: ${error.message}`);
    }
    rows.push(...(data as Row[]));
    if (data.length < 1000) break;
  }
  // one a day at most
  const due = rows.filter((a) => !a.sent_at || nyClock(new Date(a.sent_at)).date !== today);
  report.waiting = due.length;

  async function one(a: Row) {
    const to = await activeEmail(db, a.user_id, now);
    if (!to) return;
    const seen = await db.from("member_visits").select("seen_at").eq("user_id", a.user_id).maybeSingle();
    if (seen.error) throw new Error(`could not read their last visit: ${seen.error.message}`);
    const since = new Date(Math.max(Date.parse(a.told_until), seen.data ? Date.parse(seen.data.seen_at) : 0, now.getTime() - LONGEST));
    const { briefing, whole } = await readBriefing(db, a.user_id, { now, since });
    if (!whole && !opts.last) { report.later++; return; }
    // Until there is news, the time to compare with stays the same, so a slow fall adds up.
    if (!briefing || !hasNews(briefing)) { report.quiet++; return; }

    // Claim it first, so that two overlapping runs cannot both send it.
    const { data: claimed } = await db.from("change_emails").update({ told_until: now.toISOString(), sent_at: now.toISOString() }).eq("user_id", a.user_id).eq("enabled", true).eq("told_until", a.told_until).select("user_id");
    if (!claimed?.length) return;
    const unsubscribeUrl = `${site}/alerts/unsubscribe?t=${a.unsubscribe_token}`;
    try {
      await sendMail({ to, ...renderChanges(briefing, { site, manageUrl: `${site}/account#changes`, unsubscribeUrl }), unsubscribeUrl, oneClickUrl: `${site}/api/alerts/unsubscribe?t=${a.unsubscribe_token}` });
      report.sent++;
    } catch (e) {
      await db.from("change_emails").update({ told_until: a.told_until, sent_at: a.sent_at }).eq("user_id", a.user_id); // so the next run tries again
      throw e;
    }
  }

  let i = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (i < due.length && Date.now() - began < budget) {
      const a = due[i++];
      await one(a).catch((e) => { report.errors.push(`change email: ${e instanceof Error ? e.message : "failed"}`); });
    }
  }));
  report.left = due.length - i;
  return report;
}
