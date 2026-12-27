import type { Metadata } from "next";
import { AgreeFirst } from "@/components/agree-first";
import { CheckTip } from "@/components/tip/check-tip";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Check a tip" };

export default async function TipPage() {
  const user = await requireUser("/tip");
  if (!user.agreed) return <AgreeFirst />;
  return <CheckTip />;
}
