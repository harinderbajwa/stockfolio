"use server";

import { redirect } from "next/navigation";
import { unsubscribe, VISITOR } from "@/lib/alerts/unsubscribe";

export async function confirmUnsubscribe(form: FormData) {
  const t = String(form.get("t") ?? "");
  const sym = await unsubscribe(t);
  if (sym === VISITOR) redirect("/alerts/unsubscribe?done=deleted");
  redirect(`/alerts/unsubscribe?t=${encodeURIComponent(t)}&done=${sym ? "1" : "0"}`);
}
