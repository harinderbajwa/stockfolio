import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { siteUrl } from "@/lib/env";
import { syncSnaptrade } from "@/lib/brokers/snaptrade";

export const maxDuration = 60;

// SnapTrade sends the member back here after they sign in to Robinhood (or give up).
export async function GET(req: NextRequest) {
  const back = (note: string) => NextResponse.redirect(`${siteUrl()}/account?snaptrade=${note}#robinhood`);
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(`${siteUrl()}/login?next=/account`);
  const status = req.nextUrl.searchParams.get("status");
  if (status === "ABANDONED") return back("stopped");
  if (status === "ERROR") return back("failed");
  // The address alone proves nothing: whether it worked is read from SnapTrade.
  try { await syncSnaptrade(user.id); } catch { /* shown on the account page */ }
  return back("back");
}
