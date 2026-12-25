import type { Metadata } from "next";
import { AgreeFirst } from "@/components/agree-first";
import { Results } from "@/components/portfolio/results";
import { requireUser } from "@/lib/auth";
import { getFeatures } from "@/lib/features";

export const metadata: Metadata = { title: "How did I do?" };

export default async function ResultsPage() {
  const user = await requireUser("/portfolio/results");
  if (!user.agreed) return <AgreeFirst />;
  return <Results plain={(await getFeatures()).member_plans} />;
}
