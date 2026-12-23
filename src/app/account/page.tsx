import type { Metadata } from "next";
import Link from "next/link";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { helperAllowed } from "@/lib/brokers/helper";
import { snaptradeConfigured } from "@/lib/brokers/snaptrade";
import { createClient } from "@/lib/supabase/server";
import { NameForm } from "@/components/auth-forms";
import { AlertsManager } from "@/components/alerts-manager";
import { WeeklyEmail } from "@/components/weekly-email";
import { RobinhoodConnections, type Connection } from "@/components/robinhood-connections";

export const metadata: Metadata = { title: "Account" };
export const maxDuration = 60; // updating holdings waits for SnapTrade

export default async function AccountPage({ searchParams }: PageProps<"/account">) {
  const user = await requireUser("/account");
  const returned = (await searchParams).snaptrade;
  return (
    <main className="wrap settings">
      <h1>Your account</h1>
      <section data-part="Your details">
        <h2>Your details</h2>
        <p className="muted">
          Signed in as <b>{user.email}</b>{user.role === "admin" ? " · admin" : ""}
        </p>
        <NameForm fullName={user.fullName ?? ""} />
        <p><Link href="/account/password">Change your password</Link></p>
      </section>
      <Robinhood user={user} returned={typeof returned === "string" ? returned : undefined} />
      <WeeklyEmail />
      <AlertsManager />
    </main>
  );
}

async function Robinhood({ user, returned }: { user: CurrentUser; returned?: string }) {
  const db = await createClient();
  const day = (first: boolean) => db.from("imported_trades").select("traded_on").order("traded_on", { ascending: first }).limit(1);
  const [links, owned, trades, latest, held, typed] = await Promise.all([
    db.from("broker_connections").select("method, status, active, every, import_paid, accounts, sync_requested_at, last_sync_at, last_error"),
    db.from("broker_holdings").select("method, symbol").limit(1000),
    day(true), // also shows whether uploads are set up
    day(false),
    db.from("broker_holdings").select("account_id, symbol, shares, paid, estimated").eq("method", "csv").order("symbol").limit(1000),
    db.from("broker_averages").select("account_id, symbol").eq("method", "csv").limit(1000),
  ]);
  const admin = user.role === "admin";
  if (links.error) {
    // Members see nothing until the site is ready for it.
    if (!admin) return null;
    const missing = ["42P01", "PGRST205"].includes(links.error.code);
    return (
      <section id="robinhood" data-part="Robinhood">
        <h2>Robinhood</h2>
        <p className="notice error">
          {missing ? "Not set up yet: run the broker connections migration in Supabase." : "Could not load your connections. Reload the page to try again."}
        </p>
      </section>
    );
  }
  const count = (m: string) => new Set((owned.data ?? []).filter((h) => h.method === m).map((h) => h.symbol)).size;
  const entered = new Set((typed.data ?? []).map((a) => `${a.account_id} ${a.symbol}`));
  // Stocks sold in part: only Robinhood knows which shares went, so ask for its average.
  const averages = typed.error ? [] : (held.data ?? []).filter((h) => h.estimated || entered.has(`${h.account_id} ${h.symbol}`))
    .map((h) => ({ account: h.account_id as string, symbol: h.symbol as string, shares: Number(h.shares), paid: h.paid == null ? null : Number(h.paid), estimated: h.estimated as boolean }));
  return (
    <RobinhoodConnections
      connections={links.data as Connection[]}
      stocks={{ snaptrade: count("snaptrade"), helper: count("helper"), csv: count("csv") }}
      span={trades.data?.[0] && latest.data?.[0] ? { from: trades.data[0].traded_on, to: latest.data[0].traded_on } : undefined}
      averages={averages}
      averagesNote={admin && typed.error ? "To correct average costs, run the broker averages migration in Supabase." : undefined}
      offer={{
        snaptrade: snaptradeConfigured() ? "ready" : admin ? "Not set up yet: add SNAPTRADE_CLIENT_ID and SNAPTRADE_CONSUMER_KEY in Vercel." : "Not available yet.",
        csv: !trades.error ? "ready" : admin ? "Not set up yet: run the broker transactions migration in Supabase." : "Not available yet.",
        helper: helperAllowed(user) ? "ready" : "Not available yet.",
      }}
      helperNote={admin && process.env.ROBINHOOD_HELPER_FOR_MEMBERS !== "true" ? "Only you, the admin, can see this option for now." : undefined}
      returned={returned}
    />
  );
}
