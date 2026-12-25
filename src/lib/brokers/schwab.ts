import "server-only";

import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";
import type { CurrentUser } from "@/lib/auth";
import { siteUrl } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { amount, cleanSymbol, type Import } from "./holdings";

// Schwab, directly through its Trader API. The owner signs in on Schwab's own page, which sends them
// back with a one-time code. We swap that for a sign-in that lasts 7 days, keep it encrypted
// (public.broker_secrets) and read their positions with it. Everything here acts for the user id
// passed in, so callers must have checked who is asking.
//
// Schwab has no read-only sign-in: the one it gives could also place orders. The limit to reading is
// here, so keep readAccounts() the only thing that calls the trader API.

const API = () => process.env.SCHWAB_API_URL ?? "https://api.schwabapi.com"; // only set for local testing
const DAYS = 7;
/** Stocks and funds that trade like stocks. Options, mutual funds, bonds and cash are not on the charts. */
const KINDS = new Set(["EQUITY", "COLLECTIVE_INVESTMENT"]);

export const schwabConfigured = () => Boolean(process.env.SCHWAB_APP_KEY && process.env.SCHWAB_APP_SECRET);

/** Schwab's key for individuals covers only the account of the person who registered it. */
export const schwabAllowed = (user: Pick<CurrentUser, "role">) => user.role === "admin";

/** Must be the same, letter for letter, as the callback URL of the app on developer.schwab.com. */
export const schwabCallback = () => `${siteUrl()}/account/schwab`;

/** Schwab no longer accepts the sign-in, so only the member can put it right. */
class SignInAgain extends Error {}

/* ---------- keeping the sign-in ---------- */

// The keys come from the app's secret, so there is nothing more to set up. With a new secret the old
// sign-ins cannot be read, but Schwab would not accept them either.
const key = (use: string) => Buffer.from(hkdfSync("sha256", process.env.SCHWAB_APP_SECRET!, "", `stockfolio schwab ${use}`, 32));

function lock(text: string, user: string): string {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key("sign-in"), iv).setAAD(Buffer.from(user));
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}

function unlock(locked: string, user: string): string {
  const b = Buffer.from(locked, "base64");
  try {
    const d = createDecipheriv("aes-256-gcm", key("sign-in"), b.subarray(0, 12)).setAAD(Buffer.from(user)).setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch {
    throw new SignInAgain();
  }
}

/* ---------- talking to Schwab ---------- */

/** Where to send the member to sign in. Schwab hands `state` back, which shows that they started here. */
export function schwabSignIn(state: string): string {
  const u = new URL("/v1/oauth/authorize", API());
  u.search = new URLSearchParams({ response_type: "code", client_id: process.env.SCHWAB_APP_KEY!, redirect_uri: schwabCallback(), state }).toString();
  return u.href;
}

type Tokens = { access: string; refresh: string };

async function tokens(fields: Record<string, string>): Promise<Tokens> {
  const res = await fetch(new URL("/v1/oauth/token", API()), {
    method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(20_000),
    headers: { authorization: `Basic ${Buffer.from(`${process.env.SCHWAB_APP_KEY}:${process.env.SCHWAB_APP_SECRET}`).toString("base64")}` },
    body: new URLSearchParams(fields),
  });
  const j = await res.json().catch(() => null) as { access_token?: unknown; refresh_token?: unknown; error?: unknown } | null;
  if (!res.ok) {
    // Wrong keys, or an app Schwab has not approved yet: signing in again would not help.
    const why = String(j?.error ?? "").slice(0, 60);
    if ((res.status === 400 || res.status === 401) && why !== "invalid_client") throw new SignInAgain();
    throw new Error(`Schwab sign-in: HTTP ${res.status} ${why}`);
  }
  const refresh = j?.refresh_token ?? fields.refresh_token;
  if (typeof j?.access_token !== "string" || typeof refresh !== "string") throw new Error("Schwab sign-in: no token in the answer.");
  return { access: j.access_token, refresh };
}

async function readAccounts(access: string): Promise<Import> {
  const res = await fetch(new URL("/trader/v1/accounts?fields=positions", API()), {
    headers: { authorization: `Bearer ${access}`, accept: "application/json" }, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 401) throw new SignInAgain();
  if (!res.ok) throw new Error(`Schwab accounts: HTTP ${res.status}`);
  return parseAccounts(await res.json());
}

/** Turns Schwab's answer into rows to save. Throws on anything unexpected, so it can never be mistaken for "owns nothing". */
function parseAccounts(body: unknown): Import {
  const odd = (what: string) => new Error(`Schwab accounts: ${what} is not in the form we know.`);
  if (!Array.isArray(body) || !body.length) throw odd("the list");
  const out: Import = { accounts: [], holdings: [] };
  for (const { securitiesAccount: a } of body as { securitiesAccount?: { accountNumber?: unknown; positions?: unknown } }[]) {
    if (typeof a?.accountNumber !== "string" || !a.accountNumber) throw odd("an account");
    // Scrambled, so the account number itself is never saved. Its last 3 digits tell the accounts apart.
    const id = createHmac("sha256", key("accounts")).update(a.accountNumber).digest("hex").slice(0, 32);
    out.accounts.push({ id, name: `Account ending in ${a.accountNumber.slice(-3)}` });
    const positions = a.positions ?? []; // left out when the account is empty
    if (!Array.isArray(positions)) throw odd("the positions");
    for (const p of positions as { longQuantity?: unknown; averagePrice?: unknown; instrument?: { assetType?: unknown; symbol?: unknown } }[]) {
      if (typeof p?.longQuantity !== "number" || typeof p.instrument?.assetType !== "string") throw odd("a position");
      if (!KINDS.has(p.instrument.assetType)) continue;
      const symbol = cleanSymbol(p.instrument.symbol), shares = amount(p.longQuantity, 1e9); // null when sold short
      if (symbol && shares) out.holdings.push({ account: id, symbol, shares, paid: amount(p.averagePrice, 1e7) });
    }
  }
  return out;
}

/* ---------- connecting and updating ---------- */

const describe = (e: unknown) => (e instanceof SignInAgain ? "signed out" : e instanceof Error ? e.message : "unknown error");

/** Finishes signing in with the code Schwab sent back, and fetches the holdings for the first time. */
export async function connectSchwab(user: string, code: string) {
  const t = await tokens({ grant_type: "authorization_code", code, redirect_uri: schwabCallback() });
  const got = await readAccounts(t.access); // first, so nothing is kept from a sign-in that does not work
  const db = createAdminClient();
  const a = await db.from("broker_connections").upsert(
    { user_id: user, method: "schwab", sign_in_by: new Date(Date.now() + DAYS * 86_400_000).toISOString() }, { onConflict: "user_id,method" });
  const b = a.error ? a : await db.from("broker_secrets").upsert(
    { user_id: user, method: "schwab", sign_in: lock(t.refresh, user), busy_until: null }, { onConflict: "user_id,method" });
  if (b.error) throw new Error(`Could not save the Schwab sign-in: ${b.error.message}`);
  await save(user, got);
}

async function save(user: string, got: Import): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc("replace_broker_holdings", {
    p_user: user, p_method: "schwab", p_accounts: got.accounts, p_holdings: got.holdings,
  });
  if (error) throw new Error(`Could not save the holdings: ${error.message}`);
  return data === true;
}

/** Longer than using the sign-in can take, so only an update that broke off is ever overtaken. */
const TURN_MS = 60_000;

/**
 * Swaps the saved sign-in for a token to read with. Schwab may replace the sign-in each time and refuse
 * the old one from then on, so one update at a time gets a turn and the new one is saved before anything
 * else. Null when there is nothing to do: not connected, another update has the turn, or the member
 * signed in again or disconnected in the meantime.
 */
async function takeTurn(user: string): Promise<string | null> {
  const db = createAdminClient(), now = Date.now(), until = new Date(now + TURN_MS).toISOString();
  const { data, error } = await db.from("broker_secrets").update({ busy_until: until })
    .eq("user_id", user).eq("method", "schwab").not("sign_in", "is", null)
    .or(`busy_until.is.null,busy_until.lt.${new Date(now).toISOString()}`).select("sign_in");
  if (error) throw new Error(`Could not read the Schwab sign-in: ${error.message}`);
  if (!data.length) return null;

  /** Ends the turn. False when it was no longer ours, so what we know about the sign-in is out of date. */
  const finish = async (patch: { sign_in?: string }) => {
    for (let left = 2; ; left--) {
      const r = await db.from("broker_secrets").update({ ...patch, busy_until: null })
        .eq("user_id", user).eq("method", "schwab").eq("busy_until", until).select("method");
      if (!r.error) return r.data.length > 0;
      if (!left) throw new Error(`Could not save the Schwab sign-in: ${r.error.message}`);
      await new Promise((ok) => setTimeout(ok, 500));
    }
  };
  let t: Tokens;
  try {
    t = await tokens({ grant_type: "refresh_token", refresh_token: unlock(data[0].sign_in, user) });
  } catch (e) {
    const ours = await finish({}).catch(() => true); // if this fails, the turn ends by itself
    if (e instanceof SignInAgain && !ours) return null;
    throw e;
  }
  return (await finish({ sign_in: lock(t.refresh, user) })) ? t.access : null;
}

/** Fetches the holdings again and replaces the saved ones. False when nothing was updated: the member must act, or another update is at it. */
export async function syncSchwab(user: string): Promise<boolean> {
  const mark = (patch: object) => createAdminClient().from("broker_connections").update(patch).eq("user_id", user).eq("method", "schwab");
  try {
    const access = await takeTurn(user);
    return access !== null && await save(user, await readAccounts(access));
  } catch (e) {
    if (e instanceof SignInAgain) {
      await mark({ status: "attention", last_error: `Schwab needs you to sign in again, which it asks for every ${DAYS} days. Until then you see your last saved holdings.` });
      return false;
    }
    console.error("Schwab update failed:", describe(e));
    await mark({ last_error: "Could not get your holdings from Schwab. We will try again." });
    throw new Error("Schwab update failed.");
  }
}
