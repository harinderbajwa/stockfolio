"use server";

import { redirect } from "next/navigation";
import { confirmVisitor } from "@/lib/visitor/run";

export async function confirmSunday(form: FormData) {
  const t = String(form.get("t") ?? "");
  await confirmVisitor(t);
  redirect(`/email/confirm?t=${encodeURIComponent(t)}`);
}
