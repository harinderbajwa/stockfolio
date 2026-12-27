import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

// "Download my data": everything saved with the member's account, as one file. Read with their own rights, so the
// database itself makes sure that it is only theirs.

export const maxDuration = 60;
const TABLES = [
  "holdings", "broker_connections", "broker_holdings", "imported_trades", "broker_averages", "trade_replays", "member_plans", "plan_watches", "plan_log",
  "buy_plans", "watchlists", "alerts", "price_alerts", "weekly_emails", "change_emails", "member_visits", "research_choices", "research_ai_use",
] as const;
const NOT_THERE = ["42P01", "PGRST205"];
const PAGE = 1000;

export async function GET() {
  const user = await requireUser("/account"), db = await createClient();
  const read = async (table: string) => {
    const all: Record<string, unknown>[] = [];
    for (;;) {
      const { data, error } = await db.from(table).select("*").eq("user_id", user.id).range(all.length, all.length + PAGE - 1);
      if (error && NOT_THERE.includes(error.code)) return []; // its migration has not been run
      if (error) throw new Error(`${table}: ${error.message}`);
      // the keys in the links of our emails are ours to keep secret
      all.push(...data.map((row) => Object.fromEntries(Object.entries(row).filter(([k]) => k !== "user_id" && !k.endsWith("_token")))));
      if (data.length < PAGE) return all;
    }
  };
  try {
    const saved = await Promise.all(TABLES.map(async (t) => [t, await read(t)] as const)), { data } = await db.auth.getUser();
    const file = { made_at: new Date().toISOString(), account: { email: user.email, name: user.fullName, plan_to_hold: user.holdFor, joined: data.user?.created_at, agreed_to: data.user?.app_metadata?.terms ?? [] }, ...Object.fromEntries(saved) };
    return new Response(JSON.stringify(file, null, 2), {
      headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="stockfolio-my-data-${file.made_at.slice(0, 10)}.json"`, "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    console.error("Download of a member's data failed:", e instanceof Error ? e.message : "unknown error");
    return new Response("Your data could not be read. Try again in a minute.", { status: 502 }); // never a file with something missing
  }
}
