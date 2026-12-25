import "server-only";

import { siteUrl } from "@/lib/env";
import { DEFAULT_ROLE } from "@/lib/hold";
import { loadHoldings } from "@/lib/holdings";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendMail } from "./email";
import { activeMember } from "./prices";
import { nyClock } from "./rules";
import { planBack, planHits, readWeek, weekOf } from "./week";
import { renderWeek } from "./week-email";

// Sends the weekly email to everyone who turned it on. Called by /api/cron/weekly on Saturday, and
// again on Sunday for whoever was not reached. Each week goes out once per member.

type Row = { user_id: string; last_week: string | null; unsubscribe_token: string };
export type WeeklyReport = { waiting: number; sent: number; /** members with no stocks to write about */ empty: number; /** members kept for the next run */ left: number; errors: string[] };

/** No new member is started after this, to stay inside a function's 60 seconds. */
const BUDGET = 35_000, AT_ONCE = 2;

export async function runWeekly(opts: { now?: Date; force?: boolean } = {}): Promise<WeeklyReport> {
  const began = Date.now(), now = opts.now ?? new Date(), { weekday } = nyClock(now), report: WeeklyReport = { waiting: 0, sent: 0, empty: 0, left: 0, errors: [] };
  if (!opts.force && weekday !== 6 && weekday !== 0) return report;
  const db = createAdminClient(), week = weekOf(now).end, rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("weekly_emails").select("user_id, last_week, unsubscribe_token").eq("enabled", true).or(`last_week.is.null,last_week.lt.${week}`)
      .order("last_week", { nullsFirst: true }).order("user_id").range(from, from + 999);
    if (error) {
      if (["42P01", "PGRST205"].includes(error.code)) return report; // its migration has not been run
      throw new Error(`Could not read weekly emails: ${error.message}`);
    }
    rows.push(...(data as Row[]));
    if (data.length < 1000) break;
  }
  report.waiting = rows.length;

  const site = siteUrl();
  async function one(a: Row) {
    const to = await activeMember(db, a.user_id, now);
    if (!to) return;
    const { holdings, failed } = await loadHoldings(db, a.user_id);
    if (failed) throw new Error("could not read their stocks");
    // Sunday is the last try, so then it goes out with what there is.
    const w = await readWeek(holdings, to.holdFor ?? DEFAULT_ROLE, { now, patient: weekday !== 0, plans: await planHits(db, a.user_id, now), back: await planBack(db, a.user_id, now) });
    if (!w) { report.empty++; return; }

    // Claim it first, so that two overlapping runs cannot both send it.
    let claim = db.from("weekly_emails").update({ last_week: week, sent_at: now.toISOString() }).eq("user_id", a.user_id).eq("enabled", true);
    claim = a.last_week ? claim.eq("last_week", a.last_week) : claim.is("last_week", null);
    const { data: claimed } = await claim.select("user_id");
    if (!claimed?.length) return;
    const unsubscribeUrl = `${site}/alerts/unsubscribe?t=${a.unsubscribe_token}`;
    try {
      await sendMail({ to: to.email, ...renderWeek(w, { site, manageUrl: `${site}/account#weekly`, unsubscribeUrl }), unsubscribeUrl, oneClickUrl: `${site}/api/alerts/unsubscribe?t=${a.unsubscribe_token}` });
      report.sent++;
    } catch (e) {
      await db.from("weekly_emails").update({ last_week: a.last_week }).eq("user_id", a.user_id); // so the next run tries again
      throw e;
    }
  }

  let i = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (i < rows.length && Date.now() - began < BUDGET) {
      const a = rows[i++];
      await one(a).catch((e) => { report.errors.push(`weekly email: ${e instanceof Error ? e.message : "failed"}`); });
    }
  }));
  report.left = rows.length - i;
  return report;
}
