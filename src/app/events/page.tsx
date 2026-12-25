import type { Metadata } from "next";
import { AgreeFirst } from "@/components/agree-first";
import { Events } from "@/components/events/events";
import { requireUser } from "@/lib/auth";
import { addDays, asSpan, nyToday } from "@/lib/events";

export const metadata: Metadata = { title: "Events" };

export default async function EventsPage({ searchParams }: PageProps<"/events">) {
  const user = await requireUser("/events"), { from, to } = await searchParams, today = nyToday();
  if (!user.agreed) return <AgreeFirst />;
  return <Events user={user.id} holdFor={user.holdFor} today={today} first={asSpan(from, to, today) ?? { from: today, to: addDays(today, 30) }} />;
}
