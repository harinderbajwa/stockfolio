"use server";

import { createClient as createPlainClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { closeAccount } from "@/lib/close-account";
import { supabasePublishableKey, supabaseUrl } from "@/lib/env";
import { RESEARCH } from "@/lib/privacy";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// What "Your data" on the account page can do, for the signed-in member only: their id comes from the session.

/** Saves whether they take part in research, with the text they saw. Returns whether it worked. */
export async function chooseResearch(joined: boolean): Promise<boolean> {
  const user = await requireUser("/account");
  const { error } = await createAdminClient().from("research_choices").insert({ user_id: user.id, joined: joined === true, wording: RESEARCH });
  revalidatePath("/account");
  return !error;
}

type Deleted = { error: string } | undefined;

/** Deletes their account for good. Asks for the password again, so nobody else can do it on a screen left open. */
export async function deleteAccount(_: Deleted, form: FormData): Promise<Deleted> {
  const user = await requireUser("/account");
  if (user.role === "admin") return { error: "The owner's account runs the site and can't be deleted here." };
  // A client of its own, so checking the password leaves this session alone.
  const check = createPlainClient(supabaseUrl(), supabasePublishableKey(), { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await check.auth.signInWithPassword({ email: user.email, password: String(form.get("password") ?? "") });
  if (error || data.user?.id !== user.id) return { error: error?.status === 429 ? "Too many tries. Wait a few minutes." : "That password is not right. Nothing was deleted." };
  try {
    await closeAccount(user.id);
  } catch (e) {
    console.error("Deleting an account failed:", e instanceof Error ? e.message : "unknown error");
    return { error: "That did not work, and your account is still here. Try again in a minute." };
  }
  await (await createClient()).auth.signOut({ scope: "local" });
  redirect("/login?deleted=1");
}
