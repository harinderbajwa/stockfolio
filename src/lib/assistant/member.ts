import "server-only";
import { readSwitchedOn } from "@/lib/brokers/csv";
import type { LogRow } from "@/lib/look-back";
import type { createClient } from "@/lib/supabase/server";

// What the portfolio assistant may read of a member: only the one who is signed in. Each query names them, and row
// level security in the database limits it to them again. The admin client, which sees everyone, is never used here.

/** The signed-in member. Made by the route from the session, never from what somebody asks. */
export type Member = { db: Awaited<ReturnType<typeof createClient>>; userId: string };

const PAGE = 1000, NOT_SET_UP = ["42P01", "PGRST205"];

/** Everything they wrote down about their stocks, or about one, oldest first. */
export async function readLog({ db, userId }: Member, stock?: string | null): Promise<LogRow[]> {
  const rows: LogRow[] = [], old = "id, symbol, at, kind, text, price, owned, hold_for";
  let columns = `${old}, sure, why, about, facts`;
  for (;;) {
    let ask = db.from("plan_log").select(columns).eq("user_id", userId);
    if (stock) ask = ask.eq("symbol", stock);
    const { data, error } = await ask.order("id").range(rows.length, rows.length + PAGE - 1);
    if (error?.code === "42703" && columns !== old) { columns = old; continue; } // a later migration has not been run
    if (error) { if (NOT_SET_UP.includes(error.code)) return []; throw error; }
    rows.push(...(data as unknown as LogRow[]));
    if (data.length < PAGE) return rows;
  }
}

/** The stocks they have a plan for, with their words. */
export async function readPlans({ db, userId }: Member) {
  const { data, error } = await db.from("member_plans").select("symbol, why, then_do, why_at").eq("user_id", userId).limit(1000);
  if (error && !NOT_SET_UP.includes(error.code)) throw error;
  return (data ?? []) as { symbol: string; why: string; then_do: string; why_at: string }[];
}

/** The value a plan watches for now, or null. */
export async function readWatch({ db, userId }: Member, stock: string, kind: string): Promise<string | null> {
  const { data, error } = await db.from("plan_watches").select("value").eq("user_id", userId).eq("symbol", stock).eq("kind", kind).maybeSingle();
  if (error && !NOT_SET_UP.includes(error.code)) throw error;
  return data?.value ?? null;
}

/** Trades from the accounts of an uploaded report that are switched on, newest first. */
export const readTrades = async ({ db, userId }: Member) => (await readSwitchedOn(userId, db)).sort((a, b) => b.date.localeCompare(a.date));
