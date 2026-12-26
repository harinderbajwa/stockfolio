import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { readResults } from "@/lib/my-results";
import { createClient } from "@/lib/supabase/server";

// The member's uploaded trades next to the S&P 500, for /portfolio/results.

export const maxDuration = 60;

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    return NextResponse.json(await readResults(user.id, await createClient()), { headers: { "cache-control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not compare your trades." }, { status: 502 });
  }
}
