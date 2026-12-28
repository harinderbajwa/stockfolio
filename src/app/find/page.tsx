import type { Metadata } from "next";
import { AgreeFirst } from "@/components/agree-first";
import { FindStocks } from "@/components/find/find-stocks";
import { requireUser } from "@/lib/auth";
import { EVERY } from "@/lib/chart-rules/find.js";
import { getFindList, getFoundScore } from "@/lib/find";

export const metadata: Metadata = { title: "Find stocks" };
export const maxDuration = 60;

export default async function FindPage() {
  const user = await requireUser("/find");
  if (!user.agreed) return <AgreeFirst />;
  const [{ stocks, rides }, saved] = await Promise.all([getFindList(), getFoundScore(EVERY)]);
  return <FindStocks stocks={stocks} rides={rides} saved={saved && { weeks: saved.saved_weeks, first: saved.first_day }} />;
}
