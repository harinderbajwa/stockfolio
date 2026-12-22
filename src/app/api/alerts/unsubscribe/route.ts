import { NextResponse, type NextRequest } from "next/server";
import { unsubscribe } from "@/lib/alerts/unsubscribe";

// One-click unsubscribe (RFC 8058): mail apps POST here from the List-Unsubscribe header.
export async function POST(req: NextRequest) {
  const sym = await unsubscribe(req.nextUrl.searchParams.get("t"));
  if (!sym) return NextResponse.json({ error: "Unknown link." }, { status: 404 });
  return NextResponse.json({ ok: true, symbol: sym });
}
