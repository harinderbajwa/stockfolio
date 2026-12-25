"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { siteUrl } from "@/lib/env";
import { safeNext } from "@/lib/safe-next";
import { getFeatures } from "@/lib/features";
import { saveAgreement } from "@/lib/agree";
import { TERMS_VERSION } from "@/lib/terms";

export type FormState = { error?: string; message?: string } | undefined;

const TICK_THE_BOX = "Tick the box to say you have read this and agree.";
const SIGNUPS_CLOSED = "New sign-ups are closed. Ask the site owner for an invite.";

const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
// The box carries the version of the wording that was on the screen.
const ticked = (form: FormData) => form.get("agree") === TERMS_VERSION;
const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

export async function signUp(_: FormState, form: FormData): Promise<FormState> {
  const fullName = field(form, "full_name");
  const email = field(form, "email").toLowerCase();
  const password = String(form.get("password") ?? "");

  if (!(await getFeatures()).signups) return { error: SIGNUPS_CLOSED };
  if (!fullName) return { error: "Enter your name." };
  if (!validEmail(email)) return { error: "Enter a valid email address." };
  if (password.length < 8) return { error: "Use a password of at least 8 characters." };
  if (!ticked(form)) return { error: TICK_THE_BOX };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName },
      emailRedirectTo: `${siteUrl()}/auth/confirm?next=/charts`,
    },
  });
  if (error) return { error: /closed|database error saving new user/i.test(error.message) ? SIGNUPS_CLOSED : error.message };

  // For an email that already has an account, Supabase answers with a made-up user without identities.
  // If saving fails, the first page with a signal asks again.
  if (data.user?.identities?.length) await saveAgreement(data.user.id, "sign-up").catch(() => false);

  // With email confirmation turned off in Supabase, the user is signed in straight away.
  if (data.session) redirect("/charts");
  return { message: `We sent a confirmation link to ${email}. Open it to finish creating your account.` };
}

/** For members who have not agreed to the current wording yet. */
export async function agree(_: FormState, form: FormData): Promise<FormState> {
  if (!ticked(form)) return { error: TICK_THE_BOX };

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/login");
  if (!(await saveAgreement(auth.user.id, "member").catch(() => false))) return { error: "Could not save that. Try again." };
  refresh();
}

export async function signIn(_: FormState, form: FormData): Promise<FormState> {
  const email = field(form, "email").toLowerCase();
  const password = String(form.get("password") ?? "");
  if (!validEmail(email) || !password) return { error: "Enter your email and password." };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (/confirm/i.test(error.message)) return { error: "Confirm your email first: open the link we sent you." };
    if (/banned/i.test(error.message)) return { error: "This account is suspended. Contact the site admin." };
    return { error: "That email and password don't match an account." };
  }
  redirect(safeNext(field(form, "next")));
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}

export async function requestPasswordReset(_: FormState, form: FormData): Promise<FormState> {
  const email = field(form, "email").toLowerCase();
  if (!validEmail(email)) return { error: "Enter a valid email address." };

  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${siteUrl()}/auth/confirm?next=/account/password`,
  });
  // Same answer whether or not the account exists.
  return { message: `If ${email} has an account, a reset link is on its way.` };
}

export async function updatePassword(_: FormState, form: FormData): Promise<FormState> {
  const password = String(form.get("password") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  if (password.length < 8) return { error: "Use a password of at least 8 characters." };
  if (password !== confirm) return { error: "The two passwords don't match." };

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/login?next=/account/password");

  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: error.message };
  return { message: "Password saved." };
}

export async function updateName(_: FormState, form: FormData): Promise<FormState> {
  const fullName = field(form, "full_name");
  if (!fullName) return { error: "Enter your name." };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ data: { full_name: fullName } });
  if (error) return { error: error.message };
  // profiles.full_name is synced from the admin client so users can't touch their own role.
  const { data: auth } = await supabase.auth.getUser();
  if (auth.user) {
    const { createAdminClient } = await import("@/lib/supabase/admin");
    await createAdminClient().from("profiles").update({ full_name: fullName }).eq("id", auth.user.id);
  }
  return { message: "Name saved." };
}
