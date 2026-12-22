import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { ACCOUNTS, ownedFrom, type Trade, type TradeRow } from "./trades";
import type { ImportedHolding } from "./holdings";

// Trades uploaded from Robinhood's account activity report. Callers must have checked who is asking.

type Db = ReturnType<typeof createAdminClient>;

export async function saveReport(user: string, account: string, from: string, to: string, trades: TradeRow[], last: boolean) {
  const db = createAdminClient();
  const { error } = await db.rpc("save_broker_trades", { p_user: user, p_method: "csv", p_account: account, p_from: from, p_to: to, p_trades: trades });
  if (error) throw new Error(`Could not save the trades: ${error.message}`);
  if (last) await recount(user, db);
}

/** Works out the member's holdings again from all the trades they have uploaded. */
export async function recount(user: string, db: Db = createAdminClient()) {
  const byAccount = new Map<string, Trade[]>();
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from("broker_transactions").select("account_id, traded_on, symbol, kind, shares, price")
      .eq("user_id", user).eq("method", "csv").order("id").range(from, from + PAGE - 1);
    if (error) throw new Error(`Could not read the trades: ${error.message}`);
    for (const t of data) {
      const list = byAccount.get(t.account_id) ?? [];
      list.push({ date: t.traded_on, symbol: t.symbol, kind: t.kind, shares: Number(t.shares), price: t.price == null ? null : Number(t.price) });
      byAccount.set(t.account_id, list);
    }
    if (data.length < PAGE) break;
  }
  const holdings: ImportedHolding[] = [], check = new Set<string>();
  for (const [account, trades] of byAccount) {
    const r = ownedFrom(trades);
    holdings.push(...r.owned.map((o) => ({ account, ...o })));
    r.check.forEach((s) => check.add(s));
  }
  const accounts = Object.keys(ACCOUNTS).filter((id) => byAccount.has(id)).map((id) => ({ id, name: ACCOUNTS[id] }));
  const { error } = await db.rpc("replace_broker_holdings", { p_user: user, p_method: "csv", p_accounts: accounts, p_holdings: holdings });
  if (error) throw new Error(`Could not save the holdings: ${error.message}`);
  if (check.size) {
    const names = [...check].sort(), list = names.slice(0, 8).join(", ") + (names.length > 8 ? ` and ${names.length - 8} more` : "");
    await db.from("broker_connections").update({
      last_error: `We could not work out how many shares of ${list} you own, so ${names.length === 1 ? "it is" : "they are"} left out. You bought some before your report starts: upload one that begins on the day you opened the account. Or type ${names.length === 1 ? "it" : "them"} in on Charts.`,
    }).eq("user_id", user).eq("method", "csv");
  }
}

/** After a connection ends, goes by another one the member still has, the freshest first. */
export async function goByRemaining(user: string, db: Db = createAdminClient()) {
  const { data } = await db.from("broker_connections").select("method, active").eq("user_id", user).neq("status", "waiting")
    .order("last_sync_at", { ascending: false, nullsFirst: false });
  if (data?.length && !data.some((c) => c.active)) await db.rpc("use_broker_connection", { p_user: user, p_method: data[0].method });
}
