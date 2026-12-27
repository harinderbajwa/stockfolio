import type { Metadata } from "next";
import { AgreeFirst } from "@/components/agree-first";
import { requireUser } from "@/lib/auth";
import { ChartApp } from "@/components/charts/chart-app";
import { getFeatures } from "@/lib/features";
import { hasKey } from "@/lib/research-ai/ask";

export const metadata: Metadata = { title: "Charts" };

export default async function ChartsPage({ searchParams }: PageProps<"/charts">) {
  const user = await requireUser("/charts");
  if (!user.agreed) return <AgreeFirst />;
  const { denied } = await searchParams;
  const { compare, csv_import, price_levels, research_ai } = await getFeatures();
  return (
    <>
      {denied === "admin" && (
        <div className="wrap"><p className="notice error" role="alert" style={{ marginTop: 16 }}>Only admins can open the admin area.</p></div>
      )}
      <ChartApp features={{ compare, csv_import, price_levels }} user={user.id} holdFor={user.holdFor} askAi={research_ai && hasKey()} />
    </>
  );
}
