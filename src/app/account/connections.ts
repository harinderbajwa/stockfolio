"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth";
import { siteUrl } from "@/lib/env";
import { createPairingCode, helperAllowed } from "@/lib/brokers/helper";
import { EVERY, SCHWAB_STATE } from "@/lib/brokers/holdings";
import { schwabAllowed, schwabConfigured, schwabSignIn, syncSchwab } from "@/lib/brokers/schwab";
import { describe, removeSnaptrade, snaptradeConfigured, snaptradeLink, syncSnaptrade } from "@/lib/brokers/snaptrade";
import { goByRemaining, recount, saveAverages, saveReport, type AverageEntry } from "@/lib/brokers/csv";
import { ACCOUNTS, checkRows } from "@/lib/brokers/trades";
import { createAdminClient } from "@/lib/supabase/admin";

// What the Robinhood and Schwab sections of the account page can do. Every change is for the signed-in
// member only: their id comes from the session, never from the form.

export type Method = "helper" | "csv" | "schwab" | "snaptrade";
export type Result = { error?: string; url?: string; command?: string; waiting?: boolean };

const FAILED = "That did not work. Try again in a minute.";
const isMethod = (m: unknown): m is Method => m === "helper" || m === "csv" || m === "schwab" || m === "snaptrade";

/** The address of the sign-in page that connects Robinhood through SnapTrade. */
export async function connectSnaptrade(): Promise<Result> {
  const user = await requireUser("/account");
  if (!snaptradeConfigured()) return { error: "SnapTrade is not set up on this site yet." };
  try {
    return { url: await snaptradeLink(user.id) };
  } catch (e) {
    console.error("SnapTrade connect failed:", describe(e));
    return { error: "Could not reach SnapTrade. Try again in a minute." };
  }
}

/** The address of Schwab's sign-in page. */
export async function startSchwab(): Promise<Result> {
  const user = await requireUser("/account");
  if (!schwabConfigured() || !schwabAllowed(user)) return { error: "Schwab is not available yet." };
  const state = randomBytes(24).toString("base64url");
  (await cookies()).set(SCHWAB_STATE, state, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/account", maxAge: 15 * 60 });
  return { url: schwabSignIn(state) };
}

/** The command that starts the helper, with a one-time code in it. */
export async function setUpHelper(): Promise<Result> {
  const user = await requireUser("/account");
  if (!helperAllowed(user)) return { error: "The helper is not available yet." };
  try {
    const code = await createPairingCode(user.id);
    revalidatePath("/account");
    return { command: `node stockfolio-helper.mjs ${siteUrl()} ${code}` };
  } catch (e) {
    console.error(describe(e));
    return { error: FAILED };
  }
}

export async function updateNow(method: Method): Promise<Result> {
  const user = await requireUser("/account");
  if (!isMethod(method)) return { error: FAILED };
  try {
    if (method === "schwab") {
      await syncSchwab(user.id);
      return {};
    }
    if (method === "snaptrade") {
      const r = await syncSnaptrade(user.id);
      return { waiting: r === "waiting" };
    }
    if (method === "csv") {
      await recount(user.id);
      return {};
    }
    const { error } = await createAdminClient().from("broker_connections")
      .update({ sync_requested_at: new Date().toISOString() }).eq("user_id", user.id).eq("method", method);
    return error ? { error: FAILED } : {};
  } catch {
    return { error: "Could not get your holdings. Try again in a minute." };
  } finally {
    revalidatePath("/account");
  }
}

export async function saveSettings(method: Method, form: FormData): Promise<Result> {
  const user = await requireUser("/account");
  const every = String(form.get("every"));
  if (!isMethod(method) || !Object.hasOwn(EVERY, every)) return { error: FAILED };
  const { error } = await createAdminClient().rpc("save_broker_settings", {
    p_user: user.id, p_method: method, p_every: every,
    p_import_paid: form.get("import_paid") === "on", p_accounts_on: form.getAll("account").map(String),
  });
  if (error) return { error: FAILED };
  // Bring in whatever was just switched on.
  return updateNow(method);
}

/** Saves the trades the browser read from Robinhood's report. A long report comes in parts; the holdings are worked out after the last. */
export async function uploadTrades(account: string, from: string, to: string, trades: unknown, last: boolean): Promise<Result> {
  const user = await requireUser("/account");
  const rows = checkRows(trades), isDay = (d: unknown) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
  if (!rows || !Object.hasOwn(ACCOUNTS, account) || !isDay(from) || !isDay(to) || rows.some((r) => r[0] < from || r[0] > to)) return { error: FAILED };
  try {
    await saveReport(user.id, account, from, to, rows, last === true);
    return {};
  } catch (e) {
    console.error(describe(e));
    return { error: "Your trades could not be saved. Try again in a minute." };
  } finally {
    if (last) revalidatePath("/account");
  }
}

/** Saves the average costs the member copied from Robinhood, for stocks where the report cannot tell. */
export async function enterAverages(entries: AverageEntry[]): Promise<Result> {
  const user = await requireUser("/account");
  const good = Array.isArray(entries) && entries.length > 0 && entries.length <= 500 && entries.every((e) =>
    Object.hasOwn(ACCOUNTS, e?.account) && typeof e.symbol === "string" && /^[A-Z][A-Z0-9.-]{0,15}$/.test(e.symbol)
    && (e.paid === null || (typeof e.paid === "number" && e.paid > 0 && e.paid < 1e7)));
  if (!good) return { error: FAILED };
  try {
    await saveAverages(user.id, entries);
    return {};
  } catch (e) {
    console.error(describe(e));
    return { error: "The averages could not be saved. Try again in a minute." };
  } finally {
    revalidatePath("/account");
  }
}

export async function makeActive(method: Method): Promise<Result> {
  const user = await requireUser("/account");
  if (!isMethod(method)) return { error: FAILED };
  const { error } = await createAdminClient().rpc("use_broker_connection", { p_user: user.id, p_method: method });
  revalidatePath("/account");
  return error ? { error: FAILED } : {};
}

/** Ends a connection and deletes everything that came from it. */
export async function disconnect(method: Method): Promise<Result> {
  const user = await requireUser("/account");
  if (!isMethod(method)) return { error: FAILED };
  try {
    if (method === "snaptrade") await removeSnaptrade(user.id);
  } catch (e) {
    return { error: e instanceof Error ? e.message : FAILED };
  }
  const db = createAdminClient();
  const { error } = await db.from("broker_connections").delete().eq("user_id", user.id).eq("method", method);
  if (!error) {
    await goByRemaining(user.id, db);
  }
  revalidatePath("/account");
  return error ? { error: FAILED } : {};
}

/** Shows the account page afresh, for changes the helper made. */
export async function refreshAccount() {
  await requireUser("/account");
  revalidatePath("/account");
}
