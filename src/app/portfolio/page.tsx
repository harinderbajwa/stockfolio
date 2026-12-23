import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { loadHoldings } from "@/lib/holdings";
import { createClient } from "@/lib/supabase/server";
import { Portfolio } from "@/components/portfolio/portfolio";

export const metadata: Metadata = { title: "Portfolio" };

export default async function PortfolioPage() {
  const user = await requireUser("/portfolio");
  const db = await createClient();
  const [{ holdings, failed }, links, guesses] = await Promise.all([
    loadHoldings(db),
    db.from("broker_connections").select("method, last_error").eq("active", true).maybeSingle(),
    db.from("imported_positions").select("symbol", { count: "exact", head: true }).eq("estimated", true),
  ]);
  return <Portfolio user={user.id} holdFor={user.holdFor} holdings={holdings} failed={failed} problem={links.data?.last_error ?? null} estimated={guesses.count ?? 0} />;
}
