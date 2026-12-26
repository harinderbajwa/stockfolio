import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { readTrades } from "@/lib/brokers/csv";
import { DEFAULT_ROLE } from "@/lib/hold";
import { move, nyDay } from "@/lib/look-back";
import { ANSWERS } from "@/lib/plans";
import { getPast } from "@/lib/prices";
import { rebuild } from "@/lib/rebuild";
import { dueAfter, oldTrades, type OldTrade, type ReplayDay, type ReplayList } from "@/lib/replay";
import { Prices } from "@/lib/results";
import { createClient } from "@/lib/supabase/server";

// Decision Replay for uploaded trades. Without a stock: the trades that can be replayed. With one: what was known
// that day. What came of it is only sent once they have answered, so it is nowhere in the page before that.

export const maxDuration = 60;
type Db = Awaited<ReturnType<typeof createClient>>;
const json = (a: unknown, status = 200) => NextResponse.json(a, { status, headers: { "cache-control": "private, no-store" } });
const NOT_SET_UP = ["42P01", "PGRST205"];

async function market() {
  const spy = await getPast("SPY");
  if (!spy) throw new Error("no S&P 500 prices");
  return new Prices(spy);
}

async function read(user: CurrentUser, db: Db, last: string): Promise<{ trades: OldTrade[]; said: Map<string, string>; missing: boolean }> {
  const { data, error } = await db.from("broker_connections").select("accounts").eq("method", "csv").maybeSingle();
  if (error) throw error;
  const on = new Set(((data?.accounts ?? []) as { id: string; on: boolean }[]).filter((a) => a.on).map((a) => a.id));
  if (!on.size) return { trades: [], said: new Map(), missing: false };
  const [byAccount, answers, notes] = await Promise.all([
    readTrades(user.id, db),
    db.from("trade_replays").select("symbol, traded_on, kind, again").order("traded_on", { ascending: false }).limit(1000),
    db.from("plan_log").select("symbol, at").eq("kind", "decision").order("at", { ascending: false }).limit(1000),
  ]);
  const missing = !!answers.error && NOT_SET_UP.includes(answers.error.code);
  if (answers.error && !missing) throw answers.error;
  const noted = new Set((notes.data ?? []).map((n) => `${n.symbol} ${nyDay(n.at)}`));
  return {
    missing, trades: oldTrades([...byAccount].flatMap(([id, t]) => (on.has(id) ? t : [])), user.holdFor ?? DEFAULT_ROLE, last, noted),
    said: new Map((answers.data ?? []).map((r) => [`${r.symbol} ${r.traded_on} ${r.kind}`, r.again as string])),
  };
}
const keyOf = (t: OldTrade) => `${t.s} ${t.day} ${t.kind}`;

async function dayOf(user: CurrentUser, t: OldTrade, again: string | null, spy: Prices): Promise<ReplayDay> {
  const hold = user.holdFor ?? DEFAULT_ROLE, due = dueAfter(t.day, hold);
  const known = await rebuild(t.s, t.day, t.price, hold);
  const moved = again ? move({ price: t.price, text: t.kind === "buy" ? "Buy it" : "Sell all", owned: null }, t.day, due, await getPast(t.s), spy) : null;
  return { known, moved, due, again };
}

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Sign in first." }, 401);
  try {
    const spy = await market(), { trades, said, missing } = await read(user, await createClient(), spy.last), want = req.nextUrl.searchParams.get("trade");
    if (want === null) return json((missing ? { trades: [], missing: trades.length > 0 } : { trades: trades.map((t) => ({ ...t, again: said.get(keyOf(t)) ?? null })) }) satisfies ReplayList);
    const t = trades.find((x) => keyOf(x) === want);
    return t && !missing ? json(await dayOf(user, t, said.get(want) ?? null, spy)) : json({ error: "That trade is not in your report." }, 404);
  } catch {
    return json({ error: "Could not load your older trades." }, 502);
  }
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Sign in first." }, 401);
  const body = (await req.json().catch(() => null)) as { trade?: unknown; again?: unknown } | null;
  if (!Object.values(ANSWERS).some((a) => a === body?.again)) return json({ error: "Pick an answer." }, 400);
  try {
    const db = await createClient(), spy = await market(), { trades, said } = await read(user, db, spy.last), t = trades.find((x) => keyOf(x) === body!.trade);
    if (!t) return json({ error: "That trade is not in your report." }, 404);
    const first = said.get(keyOf(t)), again = first ?? (body!.again as string); // the first answer counts: it was given before the outcome
    if (!first) {
      const { error } = await db.from("trade_replays").insert({ symbol: t.s, traded_on: t.day, kind: t.kind, again });
      if (error && error.code !== "23505") throw error;
    }
    return json(await dayOf(user, t, again, spy));
  } catch {
    return json({ error: "Could not save your answer." }, 502);
  }
}
