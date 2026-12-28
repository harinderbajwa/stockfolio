import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { readAverages, readTrades } from "@/lib/brokers/csv";
import { ACCOUNTS, ownedFrom } from "@/lib/brokers/trades";
import { createClient } from "@/lib/supabase/server";
import { readTaxDates, type TaxDates } from "@/lib/tax-dates.mjs";

/** newest: the day of the newest trade we have, null without a report. off: uploaded accounts the member switched off. check: stocks whose trades do not add up. */
export type TaxAnswer = { today: string; newest: string | null; off: string[]; check: string[]; tax: TaxDates | null };

const IRA = ["roth", "traditional"];

// "Tax dates" on Portfolio, from the member's own uploaded trades (see src/lib/tax-dates.mjs). Prices are added in the browser.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const say = (a: TaxAnswer) => NextResponse.json(a, { headers: { "cache-control": "private, no-store" } });
  try {
    const db = await createClient();
    const { data, error } = await db.from("broker_connections").select("accounts").eq("method", "csv").maybeSingle();
    if (error) throw error;
    const saved = (data?.accounts ?? []) as { id: string; on: boolean }[], on = saved.filter((a) => a.on).map((a) => a.id);
    const off = saved.filter((a) => !a.on).map((a) => ACCOUNTS[a.id] ?? a.id);
    if (!on.length) return say({ today, newest: null, off, check: [], tax: null });
    const [byAccount, averages] = await Promise.all([readTrades(user.id, db), readAverages(user.id, db)]);
    const check = new Set<string>(), accounts = on.flatMap((id) => {
      const trades = byAccount.get(id);
      if (!trades) return [];
      const r = ownedFrom(trades, averages.get(id));
      r.check.forEach((s) => check.add(s));
      return [{ name: ACCOUNTS[id] ?? id, ira: IRA.includes(id), pieces: r.pieces, splits: r.splits }];
    });
    const newest = on.flatMap((id) => byAccount.get(id) ?? []).reduce((d, t) => (t.date > d ? t.date : d), "") || null;
    return say({ today, newest, off, check: [...check].sort(), tax: newest ? readTaxDates(accounts, today) : null });
  } catch {
    return NextResponse.json({ error: "Could not read your trades." }, { status: 502 });
  }
}
