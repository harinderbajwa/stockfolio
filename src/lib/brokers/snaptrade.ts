import "server-only";

import { randomUUID } from "node:crypto";
import { Snaptrade, SnaptradeAuth, SnaptradeError } from "snaptrade-typescript-sdk";
import { siteUrl } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { amount, cleanName, cleanSymbol, isStale, type Import } from "./holdings";

// Robinhood through SnapTrade. The member signs in on SnapTrade's page and approves read-only
// access; we keep the user id and secret SnapTrade gives us (public.broker_secrets) and read
// their positions with them. Everything here acts for the user id passed in, so callers must
// have checked who is asking.

/** US stocks and funds. Options, crypto and the rest are not on the charts. */
const KINDS = new Set(["stock", "etf", "adr", "cef", "preferred_stock"]);

export const snaptradeConfigured = () => Boolean(process.env.SNAPTRADE_CLIENT_ID && process.env.SNAPTRADE_CONSUMER_KEY);

function api() {
  return new Snaptrade({
    auth: SnaptradeAuth.commercialApiKey({
      clientId: process.env.SNAPTRADE_CLIENT_ID!,
      consumerKey: process.env.SNAPTRADE_CONSUMER_KEY!,
    }),
    basePath: process.env.SNAPTRADE_API_URL, // only set for local testing
    baseOptions: { timeout: 20_000 },
  });
}

type Db = ReturnType<typeof createAdminClient>;
/** Postgres and PostgREST codes for a table that is not there: the migration has not been run. */
const NOT_SET_UP = ["42P01", "PGRST205"];

type Keys = { userId: string; userSecret: string };

async function readKeys(db: Db, user: string): Promise<Keys | null> {
  const { data, error } = await db.from("broker_secrets").select("snaptrade_user, snaptrade_secret")
    .eq("user_id", user).eq("method", "snaptrade").maybeSingle();
  if (error && NOT_SET_UP.includes(error.code)) return null;
  if (error) throw new Error(`Could not read the SnapTrade keys: ${error.message}`);
  return data?.snaptrade_user && data.snaptrade_secret ? { userId: data.snaptrade_user, userSecret: data.snaptrade_secret } : null;
}

/** Registers the member with SnapTrade if needed, and returns the address of its sign-in page. */
export async function snaptradeLink(user: string): Promise<string> {
  const db = createAdminClient(), st = api();
  let keys = await readKeys(db, user);
  if (!keys) {
    // A random id, so SnapTrade never learns who the member is on Stockfolio.
    const { data } = await st.authentication.registerSnapTradeUser({ userId: randomUUID() });
    if (!data.userId || !data.userSecret) throw new Error("SnapTrade did not return a user.");
    keys = { userId: data.userId, userSecret: data.userSecret };
    const a = await db.from("broker_connections").upsert({ user_id: user, method: "snaptrade" }, { onConflict: "user_id,method" });
    const b = a.error ? a : await db.from("broker_secrets")
      .insert({ user_id: user, method: "snaptrade", snaptrade_user: keys.userId, snaptrade_secret: keys.userSecret });
    if (b.error) {
      // Do not leave behind a SnapTrade user nobody has the key to.
      await st.authentication.deleteSnapTradeUser({ userId: keys.userId }).catch(() => {});
      throw new Error(`Could not save the SnapTrade keys: ${b.error.message}`);
    }
  }
  // Signing in again repairs the existing connection instead of adding a second one.
  const { data: links } = await st.connections.listBrokerageAuthorizations(keys);
  const broken = links.find((l) => l.disabled);
  if (links.length && !broken) return `${siteUrl()}/account/snaptrade`; // already connected: just update
  const { data } = await st.authentication.loginSnapTradeUser({
    ...keys,
    broker: "ROBINHOOD",
    connectionType: "read",
    immediateRedirect: true,
    customRedirect: `${siteUrl()}/account/snaptrade`,
    ...(broken?.id ? { reconnect: broken.id } : {}),
  });
  const url = (data as { redirectURI?: string }).redirectURI;
  if (!url) throw new Error("SnapTrade did not return a sign-in page.");
  return url;
}

export type SyncResult = "done" | "waiting" | "attention" | "none";

async function read(st: ReturnType<typeof api>, keys: Keys): Promise<Import | "waiting" | "attention" | "none"> {
  const { data: links } = await st.connections.listBrokerageAuthorizations(keys);
  if (!links.length) return "none"; // never finished signing in, or removed at SnapTrade
  if (links.some((l) => l.disabled)) return "attention";
  const { data: all } = await st.accountInformation.listUserAccounts(keys);
  // The same Robinhood account can show up twice if the member connected twice.
  const seen = new Set<string>();
  const accounts = all.filter((a) => {
    const key = a.institution_account_id || a.id;
    if (a.is_paper || (a.account_category && a.account_category !== "INVESTMENT") || seen.has(key)) return false;
    return seen.add(key);
  });
  // Right after connecting, SnapTrade is still fetching. Empty would look like "owns nothing".
  if (!accounts.length || accounts.some((a) => a.sync_status?.holdings?.initial_sync_completed === false)) return "waiting";

  const out: Import = { accounts: accounts.map((a) => ({ id: a.id, name: cleanName(a.name) })), holdings: [] };
  for (const a of accounts) {
    const { data } = await st.accountInformation.getAllAccountPositions({ ...keys, accountId: a.id });
    for (const p of data.results) {
      const i = p.instrument as { kind: string; symbol?: string; raw_symbol?: string };
      if (!KINDS.has(i.kind) || p.cash_equivalent || (p.currency && p.currency !== "USD")) continue;
      const symbol = cleanSymbol(i.raw_symbol || i.symbol), shares = amount(p.units, 1e9);
      if (symbol && shares) out.holdings.push({ account: a.id, symbol, shares, paid: amount(p.cost_basis, 1e7) });
    }
  }
  return out;
}

/** Fetches the member's holdings from SnapTrade and replaces the saved ones. */
export async function syncSnaptrade(user: string): Promise<SyncResult> {
  const db = createAdminClient();
  const keys = await readKeys(db, user);
  if (!keys) return "none";
  const mark = (patch: object) => db.from("broker_connections").update(patch).eq("user_id", user).eq("method", "snaptrade");
  let got;
  try {
    got = await read(api(), keys);
  } catch (e) {
    console.error("SnapTrade update failed:", describe(e));
    await mark({ last_error: "Could not get your holdings from SnapTrade. We will try again." });
    throw new Error("SnapTrade update failed.");
  }
  if (got === "waiting") return got;
  if (got === "none") {
    await mark({ status: "attention", last_error: "The connection was removed. Sign in again to restore it." }).eq("status", "connected");
    return got;
  }
  if (got === "attention") {
    await mark({ status: "attention", last_error: "Robinhood needs you to sign in again." });
    return got;
  }
  const { data: saved, error } = await db.rpc("replace_broker_holdings", {
    p_user: user, p_method: "snaptrade", p_accounts: got.accounts, p_holdings: got.holdings,
  });
  if (error) throw new Error(`Could not save the holdings: ${error.message}`);
  return saved ? "done" : "none";
}

/** Updates every SnapTrade connection that is due, longest waiting first, until time runs out. */
export async function syncDue(budgetMs = 45_000) {
  const stop = Date.now() + budgetMs;
  const report = { due: 0, updated: 0, failed: 0 };
  if (!snaptradeConfigured()) return report;
  const { data, error } = await createAdminClient().from("broker_connections").select("user_id, every, last_sync_at")
    .eq("method", "snaptrade").eq("status", "connected").neq("every", "manual")
    .order("last_sync_at", { ascending: true, nullsFirst: true }).limit(500);
  if (error) throw new Error(`Could not read connections: ${error.message}`);
  const due = data.filter((c) => isStale(c));
  report.due = due.length;
  for (const c of due) {
    if (Date.now() > stop) break;
    try { await syncSnaptrade(c.user_id); report.updated++; } catch { report.failed++; }
  }
  return report;
}

/** Deletes the member at SnapTrade, which ends its access to Robinhood (and our bill for them). */
export async function removeSnaptrade(user: string) {
  const keys = await readKeys(createAdminClient(), user);
  if (!keys) return;
  try {
    await api().authentication.deleteSnapTradeUser({ userId: keys.userId });
  } catch (e) {
    if (e instanceof SnaptradeError && e.status === 404) return; // already gone
    console.error("SnapTrade removal failed:", describe(e));
    throw new Error("SnapTrade could not be reached, so nothing was disconnected. Try again in a minute.");
  }
}

/** An error for the server log, without the request: its address holds the member's secret. */
export function describe(e: unknown): string {
  if (e instanceof SnaptradeError) return `HTTP ${e.status ?? "?"} ${JSON.stringify(e.responseBody ?? "").slice(0, 300)}`;
  return e instanceof Error ? e.message : "unknown error";
}
