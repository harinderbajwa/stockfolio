import "server-only";

import { roleById, TIMEFRAMES, barsFor, readFrame, readLadder } from "@/lib/chart-rules/ladder";
import { factVerdict } from "@/lib/chart-rules/facts";
import { plainVerdict } from "@/lib/chart-rules/plain";
import { adviseFor, budgetAdvice, gainWords, mergePosition, shareWords } from "@/lib/chart-rules/position";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import { getFeatures } from "@/lib/features";
import { fetchDaily, fetchIntraday } from "@/lib/yahoo";
import { decide, isDue, marketWindow, type RoleId } from "./rules";
import { renderAlert, sendMail } from "./email";

// One pass of the alert job: read every due alert's ladder and email members whose
// signal just changed. Called by /api/cron/alerts on a schedule.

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

type Position = { owns: boolean; paid: number | null; shares: number | null; budget: number | null };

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

const num = (v: unknown) => (v == null ? null : Number(v));

type Db = ReturnType<typeof createAdminClient>;

/** Who owns what, keyed `user:symbol`: what members typed, with what their Robinhood account says on top. */
async function readPositions(db: Db, userIds: string[], symbols: string[]): Promise<Map<string, Position>> {
  const out = new Map<string, Position>();
  for (const h of await readOwned(db, "holdings", "user_id, symbol, owns, paid, shares, budget", userIds, symbols)) {
    out.set(`${h.user_id}:${h.symbol}`, { owns: !!h.owns, paid: num(h.paid), shares: num(h.shares), budget: num(h.budget) });
  }
  for (const h of await readOwned(db, "imported_positions", "user_id, symbol, shares, paid", userIds, symbols)) {
    const key = `${h.user_id}:${h.symbol}`;
    out.set(key, mergePosition(out.get(key), { shares: Number(h.shares), paid: num(h.paid) })!);
  }
  return out;
}

type OwnedRow = { user_id: string; symbol: string; owns?: boolean; paid: unknown; shares: unknown; budget?: unknown };

/** All matching rows of one table. Empty until its migration has been run. */
async function readOwned(db: Db, table: string, cols: string, userIds: string[], symbols: string[]): Promise<OwnedRow[]> {
  const out: OwnedRow[] = [];
  const PAGE = 1000;
  for (let i = 0; i < userIds.length; i += 200) {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db
        .from(table)
        .select(cols)
        .in("user_id", userIds.slice(i, i + 200))
        .in("symbol", symbols)
        .order("user_id")
        .order("symbol")
        .range(from, from + PAGE - 1);
      if (error) {
        if (["42P01", "PGRST205", "42703"].includes(error.code)) return out;
        // Without the answers an owner could get the wrong advice, so stop and try again next pass.
        throw new Error(`Could not read ${table}: ${error.message}`);
      }
      out.push(...(data as unknown as OwnedRow[]));
      if (data.length < PAGE) break;
    }
  }
  return out;
}

type Frames = { bias: unknown; setup: unknown; trigger: unknown };

/** The prices that matter to this member, worded as on the Trade signal card. */
function adviceRows(L: ReturnType<typeof readLadder>, R: Frames, A: NonNullable<ReturnType<typeof adviseFor>>, pos: Position): [string, string][] {
  const price = (R.trigger as { close: number }).close;
  const rows: [string, string][] = [["Price now", money(price)]];
  if (pos.owns) {
    if (A.gain != null) rows.push(["You paid", `${money(pos.paid!)} (${gainWords(A.gain)})`]);
    if (pos.shares) {
      const change = pos.paid ? `, a ${price >= pos.paid ? "gain" : "loss"} of ${money(Math.abs(price - pos.paid) * pos.shares)}` : "";
      rows.push(["You own", `${shareWords(pos.shares)}, worth ${money(pos.shares * price)}${change}`]);
    }
    if (A.exit != null) rows.push(["Price to watch", money(A.exit)]);
    if (A.aim != null) rows.push([A.key === "trim" ? "It has turned back near" : "Could rise to", money(A.aim)]);
  } else if (L.plan) {
    if (L.plan.targets.length) rows.push(["Aim for", money(L.plan.targets[0])]);
    rows.push(["Get out if it drops below", money(L.plan.invalidation)]);
  }
  return rows;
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
  const positions = await readPositions(db, userIds, [...bySymbol.keys()]);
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
  // Where members write their own plans, everyone hears the same: what the chart did, and not what to do.
  const factsOnly = (await getFeatures()).member_plans;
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
      const pos = factsOnly ? null : positions.get(`${a.user_id}:${sym}`) ?? null;
      const advice = adviseFor(L, R, pos, money);
      const next = { state: advice?.state ?? (L.state as string), side: L.side as number };
      const kind = decide(a, next, { role: a.role, notifyForming: a.notify_forming, now, owns: pos?.owns });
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
      const p = L.plan;
      // Without an answer about owning it, a downward signal is still a warning, not a call to sell.
      const warning = !advice && L.side < 0 ? plainVerdict(L) : null;
      const chartUrl = `${site}/charts?role=${a.role}#${encodeURIComponent(sym)}`;
      const unsubscribeUrl = `${site}/alerts/unsubscribe?t=${a.unsubscribe_token}`;
      const facts = factsOnly ? factVerdict(L) : null;
      const mail = renderAlert({
        kind,
        symbol: sym,
        name: loaded.name,
        roleName: role.name,
        roleHolds: role.holds,
        title: facts?.title ?? advice?.title ?? warning?.title ?? L.title,
        summary: L.summary,
        advice: facts && { text: `${facts.text} This says what the price did. It does not tell what comes next.`, note: "", rows: [["Price now", money((R.trigger as { close: number }).close)]] }
          || advice && { text: advice.text, note: [advice.note, budgetAdvice(L, advice, pos, money)].filter(Boolean).join(" "), rows: adviceRows(L, R, advice, pos!) }
          || warning && { text: warning.text, note: "", rows: [["Price now", money((R.trigger as { close: number }).close)]] },
        plan: p && !facts ? { side: p.side, entry: money(p.entry), invalidation: money(p.invalidation), targets: [...new Set<string>(p.targets.map(money))].slice(0, 2), rr: p.rr } : null,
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
