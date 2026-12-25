import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { agreements, hasAgreed, TERMS_VERSION } from "@/lib/terms";

/**
 * Saves that this person agreed to the current wording, and when. It goes in the account's app_metadata, which
 * only the secret key can write, so members can't change it. Earlier agreements are kept.
 * Only pass the id of the person who is signed in or has just signed up. Returns whether it is saved.
 */
export async function saveAgreement(id: string): Promise<boolean> {
  const { auth } = createAdminClient();
  const { data, error } = await auth.admin.getUserById(id);
  if (error || !data.user) return false;
  const saved = data.user.app_metadata.terms;
  if (hasAgreed(saved)) return true;
  const terms = [...agreements(saved), { version: TERMS_VERSION, at: new Date().toISOString() }];
  return !(await auth.admin.updateUserById(id, { app_metadata: { terms } })).error;
}
