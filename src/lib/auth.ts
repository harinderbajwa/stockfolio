import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { asRole, type RoleId } from "@/lib/hold";
import { createClient } from "@/lib/supabase/server";
import { hasAgreed } from "@/lib/terms";

export type Role = "user" | "admin";

export type CurrentUser = {
  id: string;
  email: string;
  fullName: string | null;
  role: Role;
  /** Their answer to "I plan to hold for", or null when they have not picked one. */
  holdFor: RoleId | null;
  /** Whether they agreed to the current "not advice" wording. Pages with signals show AgreeFirst until then. */
  agreed: boolean;
};

/** The signed-in user and their profile, or null. Cached for the length of one request. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, role")
    .eq("id", data.user.id)
    .maybeSingle();

  return {
    id: data.user.id,
    email: data.user.email ?? "",
    fullName: profile?.full_name ?? (data.user.user_metadata?.full_name as string | undefined) ?? null,
    role: profile?.role === "admin" ? "admin" : "user",
    holdFor: asRole(data.user.user_metadata?.hold_for),
    agreed: hasAgreed(data.user.app_metadata?.terms),
  };
});

export async function requireUser(next = "/charts"): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  return user;
}

export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser("/admin");
  if (user.role !== "admin") redirect("/charts?denied=admin");
  return user;
}
