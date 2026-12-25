import type { Metadata } from "next";
import { AgreeFirst } from "@/components/agree-first";
import { Events } from "@/components/events/events";
import { requireUser } from "@/lib/auth";
import { getFeatures } from "@/lib/features";
import { addDays, asSpan, nyToday } from "@/lib/events";

export const metadata: Metadata = { title: "Events" };

export default async function EventsPage({ searchParams }: PageProps<"/events">) {
  const user = await requireUser("/events"), { from, to } = await searchParams, today = nyToday();
  if (!user.agreed) return <AgreeFirst />;
  const { member_plans } = await getFeatures();
  return <Events plain={member_plans} user={user.id} holdFor={user.holdFor} today={today} first={asSpan(from, to, today) ?? { from: today, to: addDays(today, 30) }} />;
}
