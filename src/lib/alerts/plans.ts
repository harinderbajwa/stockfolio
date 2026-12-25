import "server-only";

import { partDue, partWords } from "@/lib/chart-rules/parts";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import { splitsSince } from "@/lib/yahoo";
import { renderPartReminder, sendMail } from "./email";
import { activeEmail, loadQuotes, lowestSince, type PriceReport } from "./prices";
import { marketWindow, nyClock } from "./rules";

// The reminders for "Buy in parts": one email when the next part is due, because its day came or
// the price fell far enough. Called by /api/cron/alerts. These go out in both versions: where members
// write their own plans no new one can be started, but one already running is theirs and keeps its reminders.

type Row = { id: string; user_id: string; symbol: string; amount: number | string | null; parts_done: number; next_on: string; dip_price: number | string; set_at: string; unsubscribe_token: string };

const money = (v: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(v);

export async function runBuyPlans(opts: { now?: Date; force?: boolean } = {}): Promise<PriceReport> {
  const now = opts.now ?? new Date(), report: PriceReport = { waiting: 0, sent: 0, errors: [] };
  if (!opts.force && marketWindow(now) === "closed") return report;
  const db = createAdminClient(), rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("buy_plans").select("id, user_id, symbol, amount, parts_done, next_on, dip_price, set_at, unsubscribe_token").is("sent_at", null).order("id").range(from, from + 999);
    if (error) {
      if (["42P01", "PGRST205"].includes(error.code)) return report; // its migration has not been run
      throw new Error(`Could not read buy plans: ${error.message}`);
    }
    rows.push(...(data as Row[]));
    if (data.length < 1000) break;
  }
  report.waiting = rows.length;

  const quotes = await loadQuotes(rows.map((r) => r.symbol), report.errors);
  const site = siteUrl(), today = nyClock(now).date;
  for (const a of rows) {
    // Without a price the date still counts.
    const q = quotes.get(a.symbol), dip = Number(a.dip_price), since = new Date(a.set_at);
    const why = partDue({ next_on: a.next_on, dip_price: dip }, today, q ? lowestSince(q, since) : null);
    if (!why) continue;
    try {
      if (why === "drop") {
        // A split makes every share cheaper without a real fall: move the price along with it.
        const split = await splitsSince(a.symbol, since);
        if (split !== 1) {
          await db.from("buy_plans").update({ dip_price: dip / split }).eq("id", a.id);
          continue;
        }
      }
      const to = await activeEmail(db, a.user_id, now);
      if (!to) continue;

      // Claim it first, so that two overlapping passes cannot both send it.
      const { data: claimed } = await db.from("buy_plans").update({ sent_at: now.toISOString() }).eq("id", a.id).eq("set_at", a.set_at).is("sent_at", null).select("id");
      if (!claimed?.length) continue;
      const unsubscribeUrl = `${site}/alerts/unsubscribe?t=${a.unsubscribe_token}`;
      const mail = renderPartReminder({
        symbol: a.symbol,
        part: a.parts_done + 1,
        why,
        drop: dip,
        price: q?.price ?? null,
        amount: a.amount == null ? null : partWords(Number(a.amount), q?.price ?? null, money),
        chartUrl: `${site}/charts?parts=1#${encodeURIComponent(a.symbol)}`,
        manageUrl: `${site}/account#alerts`,
        unsubscribeUrl,
      });
      try {
        await sendMail({ to, ...mail, unsubscribeUrl, oneClickUrl: `${site}/api/alerts/unsubscribe?t=${a.unsubscribe_token}` });
        report.sent++;
      } catch (e) {
        await db.from("buy_plans").update({ sent_at: null }).eq("id", a.id); // so the next pass tries again
        throw e;
      }
    } catch (e) {
      report.errors.push(`${a.symbol} part reminder: ${e instanceof Error ? e.message : "failed"}`);
    }
  }
  return report;
}
