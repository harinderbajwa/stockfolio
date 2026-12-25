"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { sendTest } from "@/lib/alerts/check";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import { FEATURE_KEYS } from "@/lib/features";
import { removeSnaptrade } from "@/lib/brokers/snaptrade";
import { runRecord } from "@/lib/record";
import { runScorecard } from "@/lib/scorecard";

export type AdminState = { error?: string; message?: string } | undefined;

// Long enough to mean "until an admin lifts it".
const SUSPEND = "876000h";

async function target(form: FormData) {
  const me = await requireAdmin();
  const id = String(form.get("id") ?? "");
  if (!id) throw new Error("Missing user id.");
  if (id === me.id) throw new Error("You can't change your own account from the admin area.");
  return id;
}

export async function setFeature(form: FormData) {
  await requireAdmin();
  const key = String(form.get("key") ?? "");
  if (!(FEATURE_KEYS as readonly string[]).includes(key)) throw new Error("Unknown feature.");
  const enabled = form.get("enabled") === "1";
  const { error } = await createAdminClient()
    .from("features")
    .update({ enabled, updated_at: new Date().toISOString() })
    .eq("key", key);
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
}

/** Which layout Charts, Portfolio and the menu run in, for everyone. Adds the switch the first time, so it needs no migration. */
export async function setLayout(form: FormData) {
  await requireAdmin();
  const { error } = await createAdminClient().from("features").upsert({
    key: "new_layout", enabled: form.get("layout") === "new", label: "New layout",
    description: "The answer on top and one thing at a time below, instead of everything on one page.", sort: 5, updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
}

export async function setSuspended(form: FormData) {
  const id = await target(form);
  const suspend = form.get("suspend") === "1";
  const { error } = await createAdminClient().auth.admin.updateUserById(id, { ban_duration: suspend ? SUSPEND : "none" });
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
}

export async function deleteUser(form: FormData) {
  const id = await target(form);
  await removeSnaptrade(id); // ends its access to their Robinhood account, and our bill for it
  const { error } = await createAdminClient().auth.admin.deleteUser(id);
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
}

export async function inviteUser(_: AdminState, form: FormData): Promise<AdminState> {
  await requireAdmin();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const fullName = String(form.get("full_name") ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Enter a valid email address." };

  const admin = createAdminClient();
  // Lets this email through even while new sign-ups are switched off.
  const { error: listError } = await admin.from("invites").upsert({ email });
  if (listError) return { error: listError.message };
  const { error } = await admin.auth.admin.inviteUserByEmail(email, {
    data: fullName ? { full_name: fullName } : undefined,
    // Default email template: the link lands on /auth/accept with the session in the URL fragment.
    // With the token_hash template from the README it goes to /auth/confirm instead.
    redirectTo: `${siteUrl()}/auth/accept`,
  });
  if (error) {
    await admin.from("invites").delete().eq("email", email);
    return { error: error.message };
  }
  revalidatePath("/admin");
  return { message: `Invite sent to ${email}.` };
}

/** Runs the daily scorecard job now, for the owner who does not want to wait for the schedule. */
export async function updateScorecard(): Promise<AdminState> {
  await requireAdmin();
  try {
    const { scored, note } = await runScorecard();
    revalidatePath("/scorecard");
    return { message: `${note}${scored ? ` Checked ${scored} earlier ranges.` : ""}` };
  } catch (e) {
    return { error: `Could not update the scorecard: ${e instanceof Error ? e.message : "try again later."}` };
  }
}

/** Sends the owner a test email, and shows what the mail service says when it does not go out. */
export async function testEmail(): Promise<AdminState> {
  const me = await requireAdmin();
  try {
    await sendTest(me.email);
    return { message: `Sent to ${me.email}. If it is not there in a few minutes, look in your spam folder.` };
  } catch (e) {
    return { error: `Not sent. ${e instanceof Error ? e.message : "Try again later."}` };
  }
}

/** Runs the daily record job now. The page it is called from sets how long it may take. */
export async function updateRecord(): Promise<AdminState> {
  await requireAdmin();
  try {
    const { note } = await runRecord();
    revalidatePath("/admin/record");
    return { message: note };
  } catch (e) {
    return { error: `Could not update the record: ${e instanceof Error ? e.message : "try again later."}` };
  }
}
