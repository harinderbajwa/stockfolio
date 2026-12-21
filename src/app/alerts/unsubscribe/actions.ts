"use server";

import { redirect } from "next/navigation";
import { unsubscribe } from "@/lib/alerts/unsubscribe";

export async function confirmUnsubscribe(form: FormData) {
  const t = String(form.get("t") ?? "");
  const sym = await unsubscribe(t);
  redirect(`/alerts/unsubscribe?t=${encodeURIComponent(t)}&done=${sym ? "1" : "0"}`);
}
