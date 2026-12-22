import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import type { CurrentUser } from "@/lib/auth";

// The Stockfolio helper: public/stockfolio-helper.mjs, a program members run on their own computer.
// It signs in to Robinhood there and sends us only holdings. It proves who it belongs to with a
// one-time code from the account page, swapped for a key; we keep only hashes of both.

const CODE_MINUTES = 10;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * Robinhood lets people run agents on their own computer, but does not say whether a company may
 * hand its members one. Until it does, only the site's admin sees this option.
 */
export const helperAllowed = (user: Pick<CurrentUser, "role">) =>
  user.role === "admin" || process.env.ROBINHOOD_HELPER_FOR_MEMBERS === "true";

export async function createPairingCode(user: string): Promise<string> {
  const db = createAdminClient();
  const code = randomBytes(12).toString("hex");
  const a = await db.from("broker_connections").upsert({ user_id: user, method: "helper" }, { onConflict: "user_id,method", ignoreDuplicates: true });
  const b = a.error ? a : await db.from("broker_secrets").upsert(
    { user_id: user, method: "helper", pair_hash: hash(code), pair_expires_at: new Date(Date.now() + CODE_MINUTES * 60_000).toISOString() },
    { onConflict: "user_id,method" },
  );
  if (b.error) throw new Error(`Could not create a code: ${b.error.message}`);
  return code;
}

/** Swaps a pairing code for the helper's key. Each code works once. Null when it is wrong or too old. */
export async function pair(code: string): Promise<string | null> {
  const token = randomBytes(32).toString("base64url");
  const { data, error } = await createAdminClient().from("broker_secrets")
    .update({ token_hash: hash(token), pair_hash: null, pair_expires_at: null })
    .eq("pair_hash", hash(code)).eq("method", "helper").gt("pair_expires_at", new Date().toISOString())
    .select("user_id");
  if (error) throw new Error(`Could not pair: ${error.message}`);
  return data.length ? token : null;
}

/** The member a helper's request belongs to, or null. */
export async function helperUser(req: Request): Promise<string | null> {
  const token = /^Bearer ([\w-]{43})$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token) return null;
  const { data, error } = await createAdminClient().from("broker_secrets").select("user_id")
    .eq("token_hash", hash(token)).eq("method", "helper").maybeSingle();
  if (error) throw new Error(`Could not check the helper's key: ${error.message}`);
  return data?.user_id ?? null;
}
