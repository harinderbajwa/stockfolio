import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import { getFeatures } from "@/lib/features";
import { asRole, type RoleId } from "@/lib/hold";
import { fetchQuotes, splitsSince, type Quote } from "@/lib/yahoo";
import { renderPriceAlert, sendMail } from "./email";
import { marketWindow } from "./rules";

// The other half of the alert job: one email when a stock falls to the price a member picked
// in "Help me decide". Called by /api/cron/alerts.

type Row = { id: string; user_id: string; symbol: string; price: number | string; set_at: string; unsubscribe_token: string };
export type PriceReport = { waiting: number; sent: number; errors: string[] };

const BATCH = 20;

/**
 * The lowest price since the member picked theirs that we can be sure of. The day's low counts
 * only if they picked it before that day began: earlier the same day it may have been lower already.
 */
export function lowestSince(q: Pick<Quote, "price" | "low">, setAt: Date): number {
  return q.low && setAt.getTime() < q.low.since * 1000 ? Math.min(q.low.price, q.price) : q.price;
}

/** Latest prices by symbol. A failed batch is reported and left out, to try again next pass. */
export async function loadQuotes(list: string[], errors: string[]): Promise<Map<string, Quote>> {
  const symbols = [...new Set(list)], quotes = new Map<string, Quote>();
  for (let i = 0; i < symbols.length; i += BATCH) {
    try {
      for (const q of await fetchQuotes(symbols.slice(i, i + BATCH))) quotes.set(q.s, q);
    } catch (e) {
      errors.push(`prices: ${e instanceof Error ? e.message : "unavailable"}`);
    }
  }
  return quotes;
}

/** Where to write to a member and how long they plan to hold, or null when the account is gone or suspended. */
export async function activeMember(db: ReturnType<typeof createAdminClient>, userId: string, now: Date): Promise<{ email: string; holdFor: RoleId | null } | null> {
  const { data } = await db.auth.admin.getUserById(userId);
  const until = (data?.user as { banned_until?: string } | undefined)?.banned_until;
  return !data?.user?.email || (until && Date.parse(until) > now.getTime()) ? null : { email: data.user.email, holdFor: asRole(data.user.user_metadata?.hold_for) };
}

/** A member's email address, or null when the account is gone or suspended. */
export const activeEmail = async (...args: Parameters<typeof activeMember>): Promise<string | null> => (await activeMember(...args))?.email ?? null;

export async function runPriceAlerts(opts: { now?: Date; force?: boolean } = {}): Promise<PriceReport> {
  const now = opts.now ?? new Date(), report: PriceReport = { waiting: 0, sent: 0, errors: [] };
  if (!opts.force && marketWindow(now) === "closed") return report;
  const db = createAdminClient();
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("price_alerts").select("id, user_id, symbol, price, set_at, unsubscribe_token").is("sent_at", null).order("id").range(from, from + 999);
    if (error) {
      if (["42P01", "PGRST205"].includes(error.code)) return report; // its migration has not been run
      throw new Error(`Could not read price alerts: ${error.message}`);
    }
    rows.push(...(data as Row[]));
    if (data.length < 1000) break;
  }
  report.waiting = rows.length;

  const quotes = await loadQuotes(rows.map((r) => r.symbol), report.errors);
  const site = siteUrl(), own = rows.length > 0 && (await getFeatures()).member_plans;
  for (const a of rows) {
    const q = quotes.get(a.symbol), price = Number(a.price);
    if (!q || lowestSince(q, new Date(a.set_at)) > price) continue;
    try {
      // A split makes every share cheaper without anyone losing money: move the price along with it.
      const split = await splitsSince(a.symbol, new Date(a.set_at));
      if (split !== 1) {
        await db.from("price_alerts").update({ price: price / split }).eq("id", a.id);
        continue;
      }
      const to = await activeEmail(db, a.user_id, now);
      if (!to) continue;

      // Claim it first, so that two overlapping passes cannot both send it.
      const { data: claimed } = await db.from("price_alerts").update({ sent_at: now.toISOString() }).eq("id", a.id).eq("price", a.price).is("sent_at", null).select("id");
      if (!claimed?.length) continue;
      const unsubscribeUrl = `${site}/alerts/unsubscribe?t=${a.unsubscribe_token}`;
      const mail = renderPriceAlert({ symbol: a.symbol, picked: price, price: q.price, plans: own, chartUrl: `${site}/charts${own ? "" : "?help=1"}#${encodeURIComponent(a.symbol)}`, manageUrl: `${site}/account#alerts`, unsubscribeUrl });
      try {
        await sendMail({ to, ...mail, unsubscribeUrl, oneClickUrl: `${site}/api/alerts/unsubscribe?t=${a.unsubscribe_token}` });
        report.sent++;
      } catch (e) {
        await db.from("price_alerts").update({ sent_at: null }).eq("id", a.id); // so the next pass tries again
        throw e;
      }
    } catch (e) {
      report.errors.push(`${a.symbol} price email: ${e instanceof Error ? e.message : "failed"}`);
    }
  }
  return report;
}
