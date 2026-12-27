import "server-only";

import { roleById, TIMEFRAMES, barsFor, readFrame, readLadder } from "@/lib/chart-rules/ladder";
import { factVerdict } from "@/lib/chart-rules/facts";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import { fetchDaily, fetchIntraday } from "@/lib/yahoo";
import { decide, isDue, marketWindow, type RoleId } from "./rules";
import { renderAlert, sendMail } from "./email";

// One pass of the alert job: read the prices of every due alert and email members when a direction just
// changed. Everyone hears the same: what the price did, and not what to do. Called by /api/cron/alerts on a schedule.

type AlertRow = {
  id: string;
  user_id: string;
  symbol: string;
  role: RoleId;
  notify_forming: boolean;
  last_state: string | null;
  last_side: number | null;
  last_checked_at: string | null;
  last_sent_state: string | null;
  last_sent_side: number | null;
  last_sent_at: string | null;
  unsubscribe_token: string;
};

type Bar = { t: string | number; o: number; h: number; l: number; c: number; v: number };

export type RunReport = {
  window: string;
  alerts: number;
  due: number;
  symbols: number;
  checked: number;
  sent: number;
  errors: string[];
};

/** Most symbols read in one pass, to stay well inside a function's time limit. */
const MAX_SYMBOLS = 120;
const CONCURRENCY = 4;

/** Source intervals ('1d', '1h', '15m', '5m') a role's three charts are built from. */
function sourcesFor(role: RoleId): string[] {
  const r = roleById[role];
  return [...new Set([r.bias, r.setup, r.trigger].map((tf: string) => TIMEFRAMES[tf as keyof typeof TIMEFRAMES].src))];
}

async function loadSources(sym: string, srcs: string[]) {
  const out: Record<string, Bar[]> = {};
  let name = sym;
  await Promise.all(
    srcs.map(async (k) => {
      if (k === "1d") {
        const d = await fetchDaily(sym);
        name = d.name;
        out[k] = d.rows.map((a) => ({ t: a[0], o: a[1], h: a[2], l: a[3], c: a[4], v: a[5] }));
      } else {
        out[k] = (await fetchIntraday(sym, k)).map((a) => ({ t: a[0], o: a[1], h: a[2], l: a[3], c: a[4], v: a[5] }));
      }
    }),
  );
  return { name, src: out };
}

const money = (v: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: v >= 1000 ? 0 : 2 }).format(v);

/** Runs `fn` over `items`, `n` at a time. */
async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

export async function runAlerts(opts: { now?: Date; force?: boolean } = {}): Promise<RunReport> {
  const now = opts.now ?? new Date();
  const db = createAdminClient();
  const report: RunReport = { window: marketWindow(now), alerts: 0, due: 0, symbols: 0, checked: 0, sent: 0, errors: [] };

  const { data: rows, error } = await db
    .from("alerts")
    .select("id, user_id, symbol, role, notify_forming, last_state, last_side, last_checked_at, last_sent_state, last_sent_side, last_sent_at, unsubscribe_token")
    .eq("enabled", true)
    .order("last_checked_at", { ascending: true, nullsFirst: true })
    .limit(5000);
  if (error) throw new Error(`Could not read alerts: ${error.message}`);
  const alerts = (rows ?? []) as AlertRow[];
  report.alerts = alerts.length;

  const due = alerts.filter((a) => roleById[a.role] && isDue(a.role, a.last_checked_at ? new Date(a.last_checked_at) : null, now, opts.force));
  report.due = due.length;
  const bySymbol = new Map<string, AlertRow[]>();
  for (const a of due) {
    if (!bySymbol.has(a.symbol) && bySymbol.size >= MAX_SYMBOLS) continue; // the rest wait for the next pass
    bySymbol.set(a.symbol, [...(bySymbol.get(a.symbol) ?? []), a]);
  }
  report.symbols = bySymbol.size;

  // Who to write to: profile email, skipping suspended accounts.
  const userIds = [...new Set([...bySymbol.values()].flat().map((a) => a.user_id))];
  const emails = new Map<string, string>();
  for (let i = 0; i < userIds.length; i += 200) {
    const { data } = await db.from("profiles").select("id, email").in("id", userIds.slice(i, i + 200));
    for (const p of data ?? []) if (p.email) emails.set(p.id, p.email);
  }
  const active = new Map<string, boolean>();
  async function isActive(id: string) {
    if (!active.has(id)) {
      const { data } = await db.auth.admin.getUserById(id);
      const until = (data?.user as { banned_until?: string } | undefined)?.banned_until;
      active.set(id, !!data?.user && !(until && Date.parse(until) > now.getTime()));
    }
    return active.get(id)!;
  }

  const site = siteUrl();
  await pool([...bySymbol.entries()], CONCURRENCY, async ([sym, list]) => {
    let loaded;
    try {
      loaded = await loadSources(sym, [...new Set(list.flatMap((a) => sourcesFor(a.role)))]);
    } catch (e) {
      report.errors.push(`${sym}: ${e instanceof Error ? e.message : "data unavailable"}`);
      return; // try again next pass
    }
    const frames: Record<string, unknown> = {};
    const frame = (tf: string) => (frames[tf] ??= readFrame(barsFor(tf, loaded.src), tf));

    for (const a of list) {
      const role = roleById[a.role];
      const R = { bias: frame(role.bias), setup: frame(role.setup), trigger: frame(role.trigger) };
      const L = readLadder(R, role, { fmt: money });
      const next = { state: L.state as string, side: L.side as number };
      const kind = decide(a, next, { role: a.role, notifyForming: a.notify_forming, now });
      const checkedAt = now.toISOString();

      // Claim the alert: only one overlapping pass may record (and email) this change.
      let claim = db.from("alerts").update({ last_state: next.state, last_side: next.side, last_checked_at: checkedAt }).eq("id", a.id);
      claim = a.last_checked_at ? claim.eq("last_checked_at", a.last_checked_at) : claim.is("last_checked_at", null);
      const { data: claimed, error: claimErr } = await claim.select("id");
      if (claimErr || !claimed?.length) continue;
      report.checked++;
      if (!kind) continue;

      const to = emails.get(a.user_id);
      if (!to || !(await isActive(a.user_id))) continue;
      const chartUrl = `${site}/charts?role=${a.role}#${encodeURIComponent(sym)}`;
      const unsubscribeUrl = `${site}/alerts/unsubscribe?t=${a.unsubscribe_token}`;
      const facts = factVerdict(L);
      const mail = renderAlert({
        symbol: sym,
        name: loaded.name,
        roleName: role.name,
        roleHolds: role.holds,
        title: facts.title,
        text: `${facts.text} This says what the price did. It does not tell what comes next.`,
        rows: [["Price now", money((R.trigger as { close: number }).close)]],
        chartUrl,
        manageUrl: `${site}/account#alerts`,
        unsubscribeUrl,
      });
      try {
        await sendMail({ to, ...mail, unsubscribeUrl, oneClickUrl: `${site}/api/alerts/unsubscribe?t=${a.unsubscribe_token}` });
        report.sent++;
        await db.from("alerts").update({ last_sent_state: next.state, last_sent_side: next.side, last_sent_at: checkedAt }).eq("id", a.id);
      } catch (e) {
        report.errors.push(`${sym} email: ${e instanceof Error ? e.message : "failed"}`);
        // Put the old state back so the next pass tries this email again.
        await db.from("alerts").update({ last_state: a.last_state, last_side: a.last_side }).eq("id", a.id).eq("last_checked_at", checkedAt);
      }
    }
  });
  return report;
}
