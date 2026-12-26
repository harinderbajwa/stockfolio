import "server-only";
import { readSwitchedOn } from "@/lib/brokers/csv";
import { nyDay, type LogRow } from "@/lib/look-back";
import { choices } from "@/lib/replay";
import type { createClient } from "@/lib/supabase/server";

// What the research companion may read of a member: only the one who is signed in. Each query names them, and row level
// security in the database limits it to them again. The admin client, which sees everyone, is never used here.

export type Db = Awaited<ReturnType<typeof createClient>>;
/** The signed-in member. Made by the route from the session, never from what somebody asks or an AI fills in. */
export type Member = { db: Db; userId: string };

const PAGE = 1000, NOT_SET_UP = ["42P01", "PGRST205"];

/** Everything they wrote down about their stocks, oldest first. */
export async function readLog({ db, userId }: Member, stock?: string): Promise<LogRow[]> {
  const rows: LogRow[] = [], old = "id, symbol, at, kind, text, price, owned, hold_for, sure, why, about";
  let columns = `${old}, facts`;
  for (;;) {
    let ask = db.from("plan_log").select(columns).eq("user_id", userId);
    if (stock) ask = ask.eq("symbol", stock);
    const { data, error } = await ask.order("id").range(rows.length, rows.length + PAGE - 1);
    if (error?.code === "42703" && columns !== old) { columns = old; continue; } // the replay migration has not been run
    if (error) { if (NOT_SET_UP.includes(error.code)) return []; throw error; }
    rows.push(...(data as unknown as LogRow[]));
    if (data.length < PAGE) return rows;
  }
}

/** Their reason as it stands now, and what they said they would do. */
export async function readPlan({ db, userId }: Member, stock: string) {
  const { data, error } = await db.from("member_plans").select("why, then_do, why_at").eq("user_id", userId).eq("symbol", stock).maybeSingle();
  if (error && !NOT_SET_UP.includes(error.code)) throw error;
  return data as { why: string; then_do: string; why_at: string } | null;
}

/** What their plan watched for and what came of it. */
export async function readHits({ db, userId }: Member, stock: string) {
  const { data, error } = await db.from("plan_watches").select("kind, hit_at, hit_text").eq("user_id", userId).eq("symbol", stock).limit(20);
  if (error && !NOT_SET_UP.includes(error.code)) throw error;
  return ((data ?? []) as { kind: string; hit_at: string | null; hit_text: string | null }[]).filter((w) => w.hit_at && w.hit_text);
}

/** Trades from an uploaded report. They have no reason with them, so they are never mixed with recorded decisions. */
export const readTrades = async ({ db, userId }: Member) => choices(await readSwitchedOn(userId, db));

export type Bought = { day: string; price: number | null; /** they recorded the decision at the time */ row: LogRow | null };
/** The last time they bought it, as they recorded it, or else from an uploaded report. */
export async function lastBought(m: Member, stock: string, log: LogRow[]): Promise<Bought | null> {
  const row = log.findLast((r) => r.kind === "decision" && (r.text === "Buy it" || r.text === "Buy more")), trade = (await readTrades(m)).find((t) => t.s === stock && t.kind === "buy");
  if (row && (!trade || nyDay(row.at) >= trade.day)) return { day: nyDay(row.at), price: row.price == null ? null : Number(row.price), row };
  return trade ? { day: trade.day, price: trade.price, row: null } : null;
}
