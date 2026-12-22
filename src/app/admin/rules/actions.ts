"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { ruleVersion } from "@/lib/rule-reviews";
import { createAdminClient } from "@/lib/supabase/admin";

export type ReviewState = { error?: string; message?: string } | undefined;

const MAX_NOTE = 2000;

/** Saves the note on one rule and, depending on the button pressed, marks it reviewed or not. */
export async function saveReview(_: ReviewState, form: FormData): Promise<ReviewState> {
  await requireAdmin();
  const id = String(form.get("id") ?? ""), intent = String(form.get("intent") ?? "note");
  const note = String(form.get("note") ?? "").trim();
  const version = ruleVersion(id);
  if (!version) return { error: "This rule no longer exists. Reload the page." };
  if (note.length > MAX_NOTE) return { error: `Keep the note under ${MAX_NOTE} characters.` };
  // The page they looked at may be older than the rule that is live now.
  if (intent === "review" && form.get("version") !== version) return { error: "This rule changed since you opened the page. Reload it and look again." };

  const now = new Date().toISOString();
  const { error } = await createAdminClient().from("rule_reviews").upsert({
    rule_id: id, note, updated_at: now,
    ...(intent === "review" ? { reviewed_at: now, reviewed_version: version } : intent === "undo" ? { reviewed_at: null, reviewed_version: null } : {}),
  });
  if (error) return { error: `Could not save: ${error.message}` };
  revalidatePath("/admin/rules");
  return { message: intent === "review" ? "Marked as reviewed." : intent === "undo" ? "No longer marked as reviewed." : "Note saved." };
}
