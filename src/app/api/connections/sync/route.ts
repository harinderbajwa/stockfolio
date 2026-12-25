import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { syncMember } from "@/lib/brokers/sync";

export const maxDuration = 60;

// Charts and Portfolio call this when they open, to update the member's connections that are due.
export async function POST() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  return NextResponse.json({ updated: await syncMember(user.id).catch(() => false) });
}
