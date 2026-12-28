import type { Metadata } from "next";
import { AgreeFirst } from "@/components/agree-first";
import { TestRule } from "@/components/tip/test-rule";
import { requireUser } from "@/lib/auth";
import results from "../../../../data/rule-results.json";

export const metadata: Metadata = { title: "Test a rule" };

export default async function RulePage() {
  const user = await requireUser("/tip/rule");
  if (!user.agreed) return <AgreeFirst />;
  return <TestRule results={results} />;
}
