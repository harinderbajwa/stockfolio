import "server-only";

import { siteUrl } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { NO_TABLE, visitorMissing } from "@/lib/visitor/run";
import { emailConfigured, sendMail } from "./email";

// What has to be in place before an email goes out, one step at a time, for the owner's admin page.
// It says which settings are there and never shows a value.

export type Step = { /** null: works, but not as well as it could, or we can't tell */ ok: boolean | null; name: string; text: string };

const TABLES = {
  alerts: "20261221190000_alerts.sql",
  price_alerts: "20261222220000_price_alerts.sql",
  buy_plans: "20261223000000_buy_plans.sql",
  weekly_emails: "20261223100000_weekly_emails.sql",
  change_emails: "20261228000000_change_emails.sql",
  member_plans: "20261226100000_member_plans.sql",
};
const and = (a: string[]) => (a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a.at(-1)}` : a[0]);
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export async function checkEmails(userId: string): Promise<Step[]> {
  const db = createAdminClient(), steps: Step[] = [];

  const keys = ["RESEND_API_KEY", "ALERTS_FROM_EMAIL"].filter((k) => !process.env[k]);
  const from = process.env.ALERTS_FROM_EMAIL?.match(/@([^\s>]+)/)?.[1].toLowerCase() ?? "";
  steps.push({ ok: !keys.length && !!from && !from.endsWith("vercel.app"), name: "Mail service", text: keys.length ? `Add ${and(keys)} in Vercel, then redeploy.` : `Filled in, sending from ${from || "an address we can’t read"}.${from === "resend.dev" ? " That only reaches the address you signed up to Resend with." : from.endsWith("vercel.app") ? " Resend can’t send from a vercel.app address: use a domain you own, or onboarding@resend.dev for emails to yourself." : ""}` });
  const secret = !!process.env.CRON_SECRET;
  steps.push({ ok: secret, name: "Job secret", text: secret ? "Filled in." : "Add CRON_SECRET in Vercel, then redeploy. Without it no scheduled email can go out." });

  const found = await Promise.all(Object.entries(TABLES).map(async ([table, file]) => ({ file, error: (await db.from(table).select("user_id").limit(1)).error })));
  const missing = found.filter((x) => x.error && NO_TABLE.includes(x.error.code)).map((x) => x.file), broken = found.find((x) => x.error && !NO_TABLE.includes(x.error.code));
  steps.push({ ok: !missing.length && !broken, name: "Database", text: missing.length ? `Run in Supabase: ${and(missing)}.` : broken ? `Could not be read: ${broken.error!.message}` : "Everything is there." });

  steps.push(await schedule(db));
  steps.push(await asked(db, userId));
  steps.push(await visitors(db));
  return steps;
}

type Db = ReturnType<typeof createAdminClient>;

/** Whether Supabase calls the job every minute, and what the site answered the last time. */
async function schedule(db: Db): Promise<Step> {
  const name = "Schedule", minutely = await (await createClient()).rpc("alerts_every_minute");
  if (minutely.data !== true) return { ok: null, name, text: "Once a day, after the market closes. For emails within minutes, run supabase/alerts-schedule.sql in Supabase." };
  const last = await db.rpc("alerts_last_answer");
  if (last.error) return { ok: null, name, text: "Every minute, but we can’t see if the calls get through. Run the newest supabase/alerts-schedule.sql in Supabase to show it here." };
  const a = (last.data as { status: number | null; at: string; error: string | null }[])[0];
  if (!a) return { ok: null, name, text: "Every minute on trading days. No call in the last hours." };
  const when = new Date(a.at).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " New York time";
  if (a.status === 200) return { ok: true, name, text: `Every minute. The last call worked, ${when}.` };
  return { ok: false, name, text: a.status === 401 ? `The last call was turned away: the secret in Supabase is not the CRON_SECRET in Vercel. Put the same one in supabase/alerts-schedule.sql and run it again. ${when}.`
    : a.status === 503 ? `The calls arrive, but the mail service is not set up. Last call: ${when}.`
      : `The last call failed, ${when}: ${a.status ? `the site answered ${a.status}` : a.error || "no answer"}.` };
}

/** What this member asked to be emailed about. With nothing asked for, nothing is sent. */
async function asked(db: Db, userId: string): Promise<Step> {
  const count = async (table: string, col: "enabled" | "sent_at") => {
    const q = db.from(table).select("user_id").eq("user_id", userId);
    return (await (col === "enabled" ? q.eq("enabled", true) : q.is("sent_at", null))).data?.length ?? 0;
  };
  const [alerts, prices, parts, weekly, changes, plans, watches] = await Promise.all([
    count("alerts", "enabled"), count("price_alerts", "sent_at"), count("buy_plans", "sent_at"), count("weekly_emails", "enabled"), count("change_emails", "enabled"),
    db.from("member_plans").select("symbol").eq("user_id", userId).eq("emails", true), db.from("plan_watches").select("symbol").eq("user_id", userId).is("hit_at", null),
  ]);
  const mailed = new Set(plans.data?.map((p) => p.symbol)), watched = watches.data?.filter((w) => mailed.has(w.symbol)).length ?? 0;
  const list = [watched && `${many(watched, "thing")} to watch in your plans`, alerts && many(alerts, "stock alert"), prices && many(prices, "price"), parts && many(parts, "reminder") + " from Buy in parts", weekly && "the Saturday email", changes && "the morning email when something changed"].filter((x): x is string => !!x);
  return { ok: list.length > 0, name: "What you asked for", text: list.length ? `Waiting for you: ${and(list)}. An email comes only when one of them happens.` : "Nothing, so no email is due. Turn on the weekly email on Account, or add something to watch to a plan on Charts." };
}

/** The free Sunday email for people without an account, which is optional. */
async function visitors(db: Db): Promise<Step> {
  const name = "Sunday email for visitors", missing = visitorMissing();
  const { count, error } = await db.from("visitor_emails").select("token", { count: "exact" }).not("confirmed_at", "is", null).limit(1);
  const todo = [error && (NO_TABLE.includes(error.code) ? "run 20261231000000_visitor_emails.sql in Supabase" : `fix the database (${error.message})`), missing.length && `add ${and(missing)} in Vercel, then redeploy`].filter((x): x is string => !!x);
  if (todo.length) return { ok: null, name, text: `Off, and not offered on the home page. To switch it on: ${and(todo)}.` };
  return { ok: true, name, text: `On. ${many(count ?? 0, "person").replace("persons", "people")} signed up and confirmed.` };
}

/** Sends the owner one email now. Throws with what the mail service answered when it is refused. */
export async function sendTest(to: string): Promise<void> {
  if (!emailConfigured()) throw new Error("The mail service is not set up yet: add RESEND_API_KEY and ALERTS_FROM_EMAIL in Vercel, then redeploy.");
  const text = "Emails from your Stockfolio site work. You asked for this test on the Admin page.";
  try {
    await sendMail({ to, subject: "Stockfolio test email", text: `${text}\n\n${siteUrl()}/admin`, html: `<p>${text}</p>` });
  } catch (e) {
    // The mail service answers in JSON; its message says what is wrong.
    const why = e instanceof Error ? e.message.match(/"message":\s*"((?:[^"\\]|\\.)*)"/)?.[1] : null;
    throw why ? new Error(`The mail service says: ${why}`) : e;
  }
}
