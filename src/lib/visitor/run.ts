import "server-only";

import { emailConfigured, sendMail } from "@/lib/alerts/email";
import { nyClock } from "@/lib/alerts/rules";
import { MAIN } from "@/lib/alerts/week";
import { siteUrl } from "@/lib/env";
import { addDays } from "@/lib/events";
import { getFeatures } from "@/lib/features";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchEconomic } from "@/lib/yahoo";
import { renderConfirm, renderVisitorWeek, type VisitorWeek } from "./email";

// The free Sunday email for visitors without an account: signing up, and sending it. An address is all we keep.

/**
 * Resend's free plan sends 100 emails a day, and members' alerts need some of them. The job runs on Sunday, Monday and
 * Tuesday, so the list holds three days' worth. With a paid plan, raise these.
 */
const A_DAY = 60, FIRST_A_DAY = 25, AT_MOST = 3 * A_DAY;
/** No new email is started after this, to stay inside a function's 60 seconds. Resend takes a few a second. */
const BUDGET = 40_000, PAUSE = 250;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const NO_TABLE = ["42P01", "PGRST205", "PGRST202"];

/** The postal address at the bottom of every email. US law asks for one, so without it nothing is offered or sent. */
const postal = () => process.env.VISITOR_EMAIL_ADDRESS?.trim() ?? "";
/** What is still missing in the settings. While anything is, the home page does not offer the email. */
export function visitorMissing(): string[] {
  const from = process.env.ALERTS_FROM_EMAIL ?? "";
  return [
    !emailConfigured() && "RESEND_API_KEY and ALERTS_FROM_EMAIL",
    /@resend\.dev\b/i.test(from) && "a sender on your own domain",
    !process.env.CRON_SECRET && "CRON_SECRET",
    !postal() && "VISITOR_EMAIL_ADDRESS",
  ].filter((x): x is string => !!x);
}

export type Asked = "sent" | "full" | "failed";
/** Somebody typed in an address. The answer is the same whether or not it was on the list already. */
export async function askVisitor(email: string): Promise<Asked> {
  const db = createAdminClient();
  const { data, error } = await db.rpc("visitor_email_ask", { address: email, a_day: FIRST_A_DAY, at_most: AT_MOST });
  const r = (data as { answer: "send" | "quiet" | "full"; token: string | null }[] | null)?.[0];
  if (error || !r) return "failed";
  if (r.answer === "full") return "full";
  if (r.answer === "send") {
    const site = siteUrl();
    try {
      await sendMail({ to: email, ...renderConfirm({ site, confirmUrl: `${site}/email/confirm?t=${r.token}` }) });
    } catch {
      await db.from("visitor_emails").delete().eq("token", r.token!).is("confirmed_at", null); // so that they can try again
      return "failed";
    }
  }
  return "sent";
}

/** The address that a link in one of our emails points at, or null. The address itself is not given out. */
export async function visitorByToken(token: string | null | undefined): Promise<{ confirmed: boolean } | null> {
  if (!token || !UUID.test(token)) return null;
  const { data } = await createAdminClient().from("visitor_emails").select("confirmed_at").eq("token", token).maybeSingle();
  return data && { confirmed: data.confirmed_at !== null };
}
export async function confirmVisitor(token: string): Promise<void> {
  if (UUID.test(token)) await createAdminClient().from("visitor_emails").update({ confirmed_at: new Date().toISOString() }).eq("token", token).is("confirmed_at", null);
}
/** Stops the email and deletes the address. */
export async function deleteVisitor(token: string): Promise<void> {
  if (UUID.test(token)) await createAdminClient().from("visitor_emails").delete().eq("token", token);
}

/** What this week's email says. The same for everyone. */
export async function readVisitorWeek(now = new Date()): Promise<VisitorWeek> {
  const { date: today, weekday } = nyClock(now), sunday = addDays(today, -weekday), db = createAdminClient();
  const ended = () => db.from("saved_ranges").select("symbol", { count: "exact", head: true }).gte("end_on", addDays(sunday, -7)).lt("end_on", sunday);
  const [due, held, missed] = await Promise.all([
    fetchEconomic(today, addDays(sunday, 6)).then((d) => d.map((x) => ({ day: x.day, names: x.names.filter((n) => MAIN.includes(n)) })).filter((x) => x.names.length)).catch(() => null),
    ended().eq("result", "inside"), ended().in("result", ["above", "below"]),
  ]);
  const all = (held.count ?? 0) + (missed.count ?? 0);
  return { sunday, due, ranges: held.error || missed.error || !all ? null : { held: held.count ?? 0, all } };
}

export type VisitorReport = { waiting: number; sent: number; left: number; errors: string[] };
/** Sends this week's email to those who have not had it. Called by /api/cron/visitors on Sunday, Monday and Tuesday. */
export async function runVisitors(opts: { now?: Date; force?: boolean } = {}): Promise<VisitorReport> {
  const began = Date.now(), now = opts.now ?? new Date(), { weekday, date } = nyClock(now), report: VisitorReport = { waiting: 0, sent: 0, left: 0, errors: [] };
  const db = createAdminClient(), sunday = addDays(date, -weekday);
  // An address that never confirmed goes after a week, also when nothing is sent.
  const { error: gone } = await db.from("visitor_emails").delete().is("confirmed_at", null).lt("asked_at", new Date(now.getTime() - 7 * 86_400_000).toISOString());
  if (gone && NO_TABLE.includes(gone.code)) return report; // its migration has not been run
  if (visitorMissing().length || (!opts.force && weekday > 2)) return report;

  const { data: rows, count, error } = await db.from("visitor_emails").select("token, email, last_week", { count: "exact" }).not("confirmed_at", "is", null)
    .or(`last_week.is.null,last_week.lt.${sunday}`).order("confirmed_at").limit(A_DAY);
  if (error) throw new Error(`Could not read the list: ${error.message}`);
  report.waiting = count ?? rows.length;
  if (!rows.length) return report;

  const week = await readVisitorWeek(now), site = siteUrl(), { signups } = await getFeatures();
  for (const r of rows) {
    if (Date.now() - began > BUDGET) break;
    // Claim it first, so that two overlapping runs cannot both send it.
    let claim = db.from("visitor_emails").update({ last_week: sunday }).eq("token", r.token);
    claim = r.last_week ? claim.eq("last_week", r.last_week) : claim.is("last_week", null);
    const { data: claimed } = await claim.select("token");
    if (!claimed?.length) continue;
    const stopUrl = `${site}/alerts/unsubscribe?t=${r.token}`;
    try {
      await sendMail({ to: r.email, ...renderVisitorWeek(week, { site, address: postal(), stopUrl, signups }), unsubscribeUrl: stopUrl, oneClickUrl: `${site}/api/alerts/unsubscribe?t=${r.token}` });
      report.sent++;
    } catch (e) {
      await db.from("visitor_emails").update({ last_week: r.last_week }).eq("token", r.token); // so that the next run tries again
      report.errors.push(e instanceof Error ? e.message : "failed");
    }
    await new Promise((done) => setTimeout(done, PAUSE));
  }
  report.left = report.waiting - report.sent;
  return report;
}

/** This week's email, to the owner, to see it before anyone else does. */
export async function sendVisitorPreview(to: string): Promise<void> {
  if (!emailConfigured()) throw new Error("The mail service is not set up yet: add RESEND_API_KEY and ALERTS_FROM_EMAIL in Vercel, then redeploy.");
  const site = siteUrl(), { signups } = await getFeatures();
  await sendMail({ to, ...renderVisitorWeek(await readVisitorWeek(), { site, address: postal() || "[Your postal address]", stopUrl: `${site}/alerts/unsubscribe`, signups }) });
}
