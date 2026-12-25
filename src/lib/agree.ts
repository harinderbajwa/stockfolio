import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { agreements, hasAgreed, TERMS, TERMS_VERSION, type Place } from "@/lib/terms";

const NO_TABLE = ["42P01", "PGRST205"];

/**
 * Saves that this person agreed to the current wording. Two copies: one in the account's app_metadata, which
 * decides whether they are asked again and works without a migration, and a lasting one with the exact text in
 * public.agreements, which stays when the account is deleted. Members can write neither.
 * Only call this after they ticked the box, with the id of the person who is signed in or has just signed up.
 * Returns whether it is saved.
 */
export async function saveAgreement(id: string, place: Place): Promise<boolean> {
  const db = createAdminClient();
  const { data, error } = await db.auth.admin.getUserById(id);
  if (error || !data.user) return false;
  const { app_metadata, user_metadata, email } = data.user;
  if (hasAgreed(app_metadata.terms)) return true;

  const at = new Date().toISOString();
  const kept = await db.from("agreements").upsert(
    { user_id: id, email: email ?? "", full_name: user_metadata.full_name || null, version: TERMS_VERSION, wording: TERMS, place, agreed_at: at },
    { onConflict: "user_id,version", ignoreDuplicates: true },
  );
  // Until the migration is run there is only the copy with the account; the migration then picks it up.
  if (kept.error && !NO_TABLE.includes(kept.error.code)) return false;

  const terms = [...agreements(app_metadata.terms), { version: TERMS_VERSION, at, place }];
  return !(await db.auth.admin.updateUserById(id, { app_metadata: { terms } })).error;
}

export type AgreementRecord = {
  id: number; user_id: string; email: string; full_name: string | null; version: string; wording: string; place: Place | null; agreed_at: string;
};

/** Every record, newest first, or null until the migration has been run. Call after requireAdmin(). */
export async function getAgreements(): Promise<AgreementRecord[] | null> {
  const db = createAdminClient(), all: AgreementRecord[] = [], PAGE = 1000;
  for (;;) {
    const { data, error } = await db.from("agreements").select("*").order("id", { ascending: false }).range(all.length, all.length + PAGE - 1);
    if (error) {
      if (NO_TABLE.includes(error.code)) return null;
      throw new Error(`Could not read the agreements: ${error.message}`);
    }
    all.push(...(data as AgreementRecord[]));
    if (data.length < PAGE) return all;
  }
}
