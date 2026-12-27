import type { Metadata } from "next";
import { AgreeFirst } from "@/components/agree-first";
import { requireUser } from "@/lib/auth";
import { loadHoldings } from "@/lib/holdings";
import { createClient } from "@/lib/supabase/server";
import { PortfolioPlans } from "@/components/portfolio/plans";

export const metadata: Metadata = { title: "Portfolio" };

export default async function PortfolioPage() {
  const user = await requireUser("/portfolio");
  if (!user.agreed) return <AgreeFirst />;
  const db = await createClient();
  const [{ holdings, failed }, links, guesses] = await Promise.all([
    loadHoldings(db),
    db.from("broker_connections").select("method, last_error").eq("active", true).not("last_error", "is", null).limit(1),
    db.from("imported_positions").select("symbol", { count: "exact", head: true }).eq("estimated", true),
  ]);
  const bad = links.data?.[0];
  return <PortfolioPlans user={user.id} holdFor={user.holdFor} holdings={holdings} failed={failed} problem={bad ? { text: bad.last_error, at: bad.method === "schwab" ? "schwab" : "robinhood" } : null} estimated={guesses.count ?? 0} />;
}
