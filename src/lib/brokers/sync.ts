import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { isStale } from "./holdings";
import { schwabConfigured, syncSchwab } from "./schwab";
import { snaptradeConfigured, syncSnaptrade } from "./snaptrade";

// Keeps up to date the connections that the site itself fetches. Each broker stands on its own: one
// without keys is skipped, and one that fails does not hold up the others. A new broker needs one line here.
// The Robinhood helper keeps its own time, and uploaded reports are never fetched.

/** `sync` answers whether new holdings were saved, and throws when it failed. */
const BROKERS: { method: string; configured: () => boolean; sync: (user: string) => Promise<boolean> }[] = [
  { method: "schwab", configured: schwabConfigured, sync: syncSchwab },
  { method: "snaptrade", configured: snaptradeConfigured, sync: async (user) => (await syncSnaptrade(user)) === "done" },
];
const inUse = () => BROKERS.filter((b) => b.configured());

const due = () => createAdminClient().from("broker_connections").select("user_id, method, every, last_sync_at")
  .in("method", inUse().map((b) => b.method)).eq("status", "connected").neq("every", "manual");

/** Updates one member's connections that are due. True when anything new was saved. */
export async function syncMember(user: string): Promise<boolean> {
  if (!inUse().length) return false;
  const { data } = await due().eq("user_id", user).eq("active", true);
  const done = await Promise.allSettled((data ?? []).filter((c) => isStale(c)).map((c) => BROKERS.find((b) => b.method === c.method)!.sync(user)));
  return done.some((d) => d.status === "fulfilled" && d.value);
}

/** Updates every connection that is due, longest waiting first, until time runs out. */
export async function syncDue(budgetMs = 45_000) {
  const stop = Date.now() + budgetMs;
  const report = { due: 0, updated: 0, failed: 0 };
  if (!inUse().length) return report;
  const { data, error } = await due().order("last_sync_at", { ascending: true, nullsFirst: true }).limit(500);
  if (error) throw new Error(`Could not read connections: ${error.message}`);
  const list = data.filter((c) => isStale(c));
  report.due = list.length;
  for (const c of list) {
    if (Date.now() > stop) break;
    try { if (await BROKERS.find((b) => b.method === c.method)!.sync(c.user_id)) report.updated++; else report.failed++; } catch { report.failed++; }
  }
  return report;
}
