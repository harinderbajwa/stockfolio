"use server";

import { headers } from "next/headers";
import { askVisitor, visitorMissing } from "@/lib/visitor/run";

export type SundayState = { sent?: boolean; error?: string } | undefined;

const HOUR = 3_600_000, TRIES = 5;
/** Tries from one internet address in the last hour, in this server's memory only. We never save it. */
const tries = new Map<string, number[]>();
function tooMany(from: string) {
  const now = Date.now(), mine = (tries.get(from) ?? []).filter((t) => now - t < HOUR);
  if (tries.size > 5000) tries.clear();
  tries.set(from, [...mine, now]);
  return mine.length >= TRIES;
}

/** A visitor asks for the Sunday email. It starts only after a click in the email we send now. */
export async function askSunday(_: SundayState, form: FormData): Promise<SundayState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (form.get("website")) return { sent: true }; // a field people don't see: only a program fills it in
  if (email.length > 254 || !/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z0-9-]{2,}$/.test(email)) return { error: "That does not look like an email address." };
  if (visitorMissing().length) return { error: "This email is not available right now." };
  if (tooMany((await headers()).get("x-forwarded-for")?.split(",")[0].trim() ?? "")) return { error: "Too many tries. Please try again in an hour." };
  const answer = await askVisitor(email).catch(() => "failed" as const);
  if (answer === "full") return { error: "The list is full for now. Please try again another day." };
  if (answer === "failed") return { error: "That did not work. Please try again later." };
  return { sent: true };
}
