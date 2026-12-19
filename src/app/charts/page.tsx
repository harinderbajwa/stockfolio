import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { ChartApp } from "@/components/charts/chart-app";

export const metadata: Metadata = { title: "Charts" };

export default async function ChartsPage({ searchParams }: PageProps<"/charts">) {
  await requireUser("/charts");
  const { denied } = await searchParams;
  return (
    <>
      {denied === "admin" && (
        <div className="wrap"><p className="notice error" role="alert" style={{ marginTop: 16 }}>Only admins can open the admin area.</p></div>
      )}
      <ChartApp />
    </>
  );
}
