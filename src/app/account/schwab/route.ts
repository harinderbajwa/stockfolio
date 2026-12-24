import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { siteUrl } from "@/lib/env";
import { SCHWAB_STATE } from "@/lib/brokers/holdings";
import { connectSchwab, schwabAllowed, schwabConfigured } from "@/lib/brokers/schwab";

export const maxDuration = 60;

// Schwab sends the member back here after they sign in (or give up).
export async function GET(req: NextRequest) {
  const back = (note: string) => {
    const res = NextResponse.redirect(`${siteUrl()}/account?schwab=${note}#schwab`);
    res.cookies.delete({ name: SCHWAB_STATE, path: "/account" });
    return res;
  };
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(`${siteUrl()}/login?next=/account`);
  if (!schwabConfigured() || !schwabAllowed(user)) return back("failed");
  const q = req.nextUrl.searchParams, code = q.get("code"), state = req.cookies.get(SCHWAB_STATE)?.value;
  // Without this check, someone could trick a member into connecting an account that is not theirs.
  if (!state || q.get("state") !== state) return back("failed");
  if (!code) return back("stopped");
  try {
    await connectSchwab(user.id, code);
    return back("done");
  } catch (e) {
    console.error("Schwab connect failed:", e instanceof Error ? e.message || "sign-in refused" : "unknown error");
    return back("failed");
  }
}
