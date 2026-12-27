import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { TICKER_RE } from "@/lib/yahoo";

// The saved research records of one stock (src/lib/research.ts). Without `no`: their numbers and dates, newest first.
// With it: that record, and the one before it to show what changed. The same answer for every member.

const none = { "cache-control": "private, no-store" };

export async function GET(req: Request, ctx: RouteContext<"/api/research/[symbol]">) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "Sign in to see this." }, { status: 401 });
  const sym = (await ctx.params).symbol.toUpperCase(), asked = new URL(req.url).searchParams.get("no");
  if (!TICKER_RE.test(sym) || (asked !== null && !/^[1-9]\d{0,6}$/.test(asked))) return NextResponse.json({ error: "Unknown record." }, { status: 404 });

  if (asked === null) {
    const { data: list, error } = await supabase.from("research_records").select("no,made_on").eq("symbol", sym).order("no", { ascending: false }).limit(500);
    // before the migration is run there are no records, and Charts works without them
    if (error && !["42P01", "PGRST205"].includes(error.code)) return NextResponse.json({ error: "Could not load the records." }, { status: 502 });
    return NextResponse.json(list ?? [], { headers: none });
  }
  const no = Number(asked), { data: rows, error } = await supabase.from("research_records").select("no,made_on,rules,content").eq("symbol", sym).in("no", [no, no - 1]);
  if (error) return NextResponse.json({ error: "Could not load this record." }, { status: 502 });
  const record = rows.find((r) => r.no === no);
  if (!record) return NextResponse.json({ error: "Unknown record." }, { status: 404 });
  return NextResponse.json({ record, before: rows.find((r) => r.no === no - 1) ?? null }, { headers: none });
}
