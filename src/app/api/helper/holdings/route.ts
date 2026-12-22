import { NextResponse } from "next/server";
import { goByRemaining } from "@/lib/brokers/csv";
import { helperUser } from "@/lib/brokers/helper";
import { isStale, parseImport } from "@/lib/brokers/holdings";
import { createAdminClient } from "@/lib/supabase/admin";

// GET: the helper asks for the member's settings and whether an update is due.
// PUT: the helper sends the member's holdings. DELETE: the member removed the helper on their computer.

const denied = () => NextResponse.json({ error: "This helper is no longer connected to Stockfolio." }, { status: 401 });

export async function GET(req: Request) {
  const user = await helperUser(req);
  if (!user) return denied();
  const { data, error } = await createAdminClient().from("broker_connections")
    .select("every, import_paid, accounts, last_sync_at, sync_requested_at").eq("user_id", user).eq("method", "helper").single();
  if (error) return NextResponse.json({ error: "Could not read your settings." }, { status: 500 });
  return NextResponse.json({
    due: !data.last_sync_at || !!data.sync_requested_at || isStale(data),
    import_paid: data.import_paid,
    accounts_off: (data.accounts as { id: string; on: boolean }[]).filter((a) => !a.on).map((a) => a.id),
  });
}

export async function PUT(req: Request) {
  const user = await helperUser(req);
  if (!user) return denied();
  const text = await req.text();
  let body: unknown = null;
  if (text.length < 500_000) try { body = JSON.parse(text); } catch { /* answered below */ }

  const db = createAdminClient();
  // The helper could not read Robinhood. Keep the last holdings and say so on the account page.
  const problem = (body as { problem?: unknown } | null)?.problem;
  if (problem === "sign_in" || problem === "unreadable") {
    await db.from("broker_connections").update(problem === "sign_in"
      ? { status: "attention", last_error: "Robinhood needs you to sign in again. Start the helper on your computer to do that." }
      : { last_error: "The helper could not read your Robinhood holdings." }).eq("user_id", user).eq("method", "helper");
    return NextResponse.json({ ok: true });
  }

  const update = parseImport(body);
  if (!update) return NextResponse.json({ error: "Not a valid update." }, { status: 400 });
  const { data: saved, error } = await db.rpc("replace_broker_holdings", {
    p_user: user, p_method: "helper", p_accounts: update.accounts, p_holdings: update.holdings,
  });
  if (error) return NextResponse.json({ error: "Could not save the holdings." }, { status: 500 });
  return saved ? NextResponse.json({ ok: true, stocks: new Set(update.holdings.map((h) => h.symbol)).size }) : denied();
}

export async function DELETE(req: Request) {
  const user = await helperUser(req);
  if (!user) return denied();
  const db = createAdminClient();
  const { error } = await db.from("broker_connections").delete().eq("user_id", user).eq("method", "helper");
  if (error) return NextResponse.json({ error: "Could not disconnect." }, { status: 500 });
  await goByRemaining(user, db);
  return NextResponse.json({ ok: true });
}
