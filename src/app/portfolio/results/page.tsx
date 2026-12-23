import type { Metadata } from "next";
import { Results } from "@/components/portfolio/results";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "How did I do?" };

export default async function ResultsPage() {
  await requireUser("/portfolio/results");
  return <Results />;
}
