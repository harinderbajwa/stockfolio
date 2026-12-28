import type { Metadata } from "next";
import { AgreeFirst } from "@/components/agree-first";
import { FindDividends } from "@/components/dividends/find-dividends";
import { requireUser } from "@/lib/auth";
import { getDividendList } from "@/lib/dividends";

export const metadata: Metadata = { title: "Find dividends" };
export const maxDuration = 60;

export default async function DividendsPage() {
  const user = await requireUser("/find/dividends");
  if (!user.agreed) return <AgreeFirst />;
  return <FindDividends {...await getDividendList()} />;
}
