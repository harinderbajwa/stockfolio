import { NextResponse } from "next/server";
import { pair } from "@/lib/brokers/helper";

// The helper swaps the one-time code from the account page for its own key.
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  const token = /^[a-f0-9]{24}$/.test(code) ? await pair(code) : null;
  if (!token) return NextResponse.json({ error: "That code is wrong or has expired. Get a new one from your account page." }, { status: 400 });
  return NextResponse.json({ token });
}
