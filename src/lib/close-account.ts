import "server-only";
import { removeSnaptrade } from "@/lib/brokers/snaptrade";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Deletes an account and everything saved with it: every table points at auth.users and goes along. What stays is
 * the record of what they agreed to (public.agreements), as the privacy page says. Throws when nothing was deleted.
 * Callers must have checked who is asking.
 */
export async function closeAccount(id: string) {
  const db = createAdminClient(), { data } = await db.auth.admin.getUserById(id);
  await removeSnaptrade(id); // ends its access to their Robinhood account, and our bill for it
  const { error } = await db.auth.admin.deleteUser(id);
  if (error) throw new Error(error.message);
  if (data.user?.email) await db.from("invites").delete().eq("email", data.user.email);
}
