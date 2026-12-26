import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { ACCOUNTS, ownedFrom, type Average, type Trade, type TradeRow } from "./trades";
import type { ImportedHolding } from "./holdings";

// Trades uploaded from Robinhood's account activity report. Callers must have checked who is asking.

type Db = ReturnType<typeof createAdminClient>;

export async function saveReport(user: string, account: string, from: string, to: string, trades: TradeRow[], last: boolean) {
  const db = createAdminClient();
  const { error } = await db.rpc("save_broker_trades", { p_user: user, p_method: "csv", p_account: account, p_from: from, p_to: to, p_trades: trades });
  if (error) throw new Error(`Could not save the trades: ${error.message}`);
  if (last) await recount(user, db);
}

const PAGE = 1000, AT_ONCE = 8;

/** All the trades a member has uploaded, by account. */
export async function readTrades(user: string, db: Db): Promise<Map<string, Trade[]>> {
  const byAccount = new Map<string, Trade[]>();
  const page = async (n: number) => {
    const { data, error } = await db.from("broker_transactions").select("account_id, traded_on, symbol, kind, shares, price, auto")
      .eq("user_id", user).eq("method", "csv").order("id").range(n * PAGE, (n + 1) * PAGE - 1);
    if (error) throw new Error(`Could not read the trades: ${error.message}`);
    return data;
  };
  // Someone with daily recurring buys has many pages, so read several at a time.
  for (let n = 0, more = true; more; n += n ? AT_ONCE : 1) {
    const pages = await Promise.all(Array.from({ length: n ? AT_ONCE : 1 }, (_, i) => page(n + i)));
    more = pages[pages.length - 1].length === PAGE;
    for (const t of pages.flat()) {
      const list = byAccount.get(t.account_id) ?? [];
      list.push({ date: t.traded_on, symbol: t.symbol, kind: t.kind, shares: Number(t.shares), price: t.price == null ? null : Number(t.price), auto: t.auto });
      byAccount.set(t.account_id, list);
    }
  }
  return byAccount;
}

/** The table or column is not there: the averages migration has not been run. */
const NOT_SET_UP = ["42P01", "PGRST205", "42703", "PGRST204"];

/** The uploaded trades of the accounts that are switched on. */
export async function readSwitchedOn(user: string, db: Db): Promise<Trade[]> {
  const { data, error } = await db.from("broker_connections").select("accounts").eq("method", "csv").maybeSingle();
  if (error) throw error;
  const on = new Set(((data?.accounts ?? []) as { id: string; on: boolean }[]).filter((a) => a.on).map((a) => a.id));
  return on.size ? [...(await readTrades(user, db))].flatMap(([id, t]) => (on.has(id) ? t : [])) : [];
}

/** The averages the member copied from Robinhood, by account. */
export async function readAverages(user: string, db: Db): Promise<Map<string, Average[]>> {
  const byAccount = new Map<string, Average[]>();
  const { data, error } = await db.from("broker_averages").select("account_id, symbol, as_of, shares, paid").eq("user_id", user).eq("method", "csv").limit(1000);
  if (error && !NOT_SET_UP.includes(error.code)) throw new Error(`Could not read the averages: ${error.message}`);
  for (const a of data ?? []) {
    byAccount.set(a.account_id, [...(byAccount.get(a.account_id) ?? []), { symbol: a.symbol, on: a.as_of, shares: Number(a.shares), paid: Number(a.paid) }]);
  }
  return byAccount;
}

export type AverageEntry = { account: string; symbol: string; /** null takes it back */ paid: number | null };

/** Saves averages copied from Robinhood. Each one is for the shares held after the last uploaded trade. */
export async function saveAverages(user: string, entries: AverageEntry[]) {
  const db = createAdminClient();
  for (const account of new Set(entries.map((e) => e.account))) {
    const mine = entries.filter((e) => e.account === account), symbols = mine.map((e) => e.symbol);
    const [last, held] = await Promise.all([
      db.from("broker_transactions").select("traded_on").eq("user_id", user).eq("method", "csv").eq("account_id", account)
        .order("traded_on", { ascending: false }).limit(1).maybeSingle(),
      db.from("broker_holdings").select("symbol, shares").eq("user_id", user).eq("method", "csv").eq("account_id", account).in("symbol", symbols),
    ]);
    if (last.error || held.error) throw new Error(`Could not read the holdings: ${(last.error ?? held.error)!.message}`);
    const shares = new Map(held.data.map((h) => [h.symbol, h.shares]));
    const rows = mine.filter((e) => e.paid != null && last.data && shares.has(e.symbol))
      .map((e) => ({ user_id: user, method: "csv", account_id: account, symbol: e.symbol, as_of: last.data!.traded_on, shares: shares.get(e.symbol), paid: e.paid }));
    const gone = mine.filter((e) => e.paid == null).map((e) => e.symbol);
    const table = () => db.from("broker_averages");
    const saved = rows.length ? await table().upsert(rows) : null;
    const removed = gone.length ? await table().delete().eq("user_id", user).eq("method", "csv").eq("account_id", account).in("symbol", gone) : null;
    const error = saved?.error ?? removed?.error;
    if (error) throw new Error(`Could not save the averages: ${error.message}`);
  }
  await recount(user, db);
}

/** Works out the member's holdings again from all the trades they have uploaded. */
export async function recount(user: string, db: Db = createAdminClient()) {
  const [byAccount, averages] = await Promise.all([readTrades(user, db), readAverages(user, db)]);
  const estimated = new Map<string, string[]>();
  const holdings: ImportedHolding[] = [], check = new Set<string>();
  for (const [account, trades] of byAccount) {
    const r = ownedFrom(trades, averages.get(account));
    estimated.set(account, r.owned.filter((o) => o.estimated).map((o) => o.symbol));
    holdings.push(...r.owned.map(({ symbol, shares, paid }) => ({ account, symbol, shares, paid })));
    r.check.forEach((s) => check.add(s));
  }
  const accounts = Object.keys(ACCOUNTS).filter((id) => byAccount.has(id)).map((id) => ({ id, name: ACCOUNTS[id] }));
  const { error } = await db.rpc("replace_broker_holdings", { p_user: user, p_method: "csv", p_accounts: accounts, p_holdings: holdings });
  if (error) throw new Error(`Could not save the holdings: ${error.message}`);
  // Fails without harm until the averages migration has been run.
  for (const [account, symbols] of estimated) {
    if (symbols.length) await db.from("broker_holdings").update({ estimated: true }).eq("user_id", user).eq("method", "csv").eq("account_id", account).in("symbol", symbols);
  }
  if (check.size) {
    const names = [...check].sort(), list = names.slice(0, 8).join(", ") + (names.length > 8 ? ` and ${names.length - 8} more` : "");
    await db.from("broker_connections").update({
      last_error: `We could not work out how many shares of ${list} you own, so ${names.length === 1 ? "it is" : "they are"} left out. You bought some before your report starts: upload one that begins on the day you opened the account. Or type ${names.length === 1 ? "it" : "them"} in on Charts.`,
    }).eq("user_id", user).eq("method", "csv");
  }
}

/** After a Robinhood connection ends, goes by another one the member still has, the freshest first. */
export async function goByRemaining(user: string, db: Db = createAdminClient()) {
  const { data } = await db.from("broker_connections").select("method, active").eq("user_id", user).neq("method", "schwab").neq("status", "waiting")
    .order("last_sync_at", { ascending: false, nullsFirst: false });
  if (data?.length && !data.some((c) => c.active)) await db.rpc("use_broker_connection", { p_user: user, p_method: data[0].method });
}
