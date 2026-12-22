"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import { removeSnaptrade } from "@/lib/brokers/snaptrade";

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

export async function setRole(form: FormData) {
  const id = await target(form);
  const role = form.get("role") === "admin" ? "admin" : "user";
  const { error } = await createAdminClient().from("profiles").update({ role }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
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

  const { error } = await createAdminClient().auth.admin.inviteUserByEmail(email, {
    data: fullName ? { full_name: fullName } : undefined,
    // Default email template: the link lands on /auth/accept with the session in the URL fragment.
    // With the token_hash template from the README it goes to /auth/confirm instead.
    redirectTo: `${siteUrl()}/auth/accept`,
  });
  if (error) return { error: error.message };
  revalidatePath("/admin");
  return { message: `Invite sent to ${email}.` };
}
