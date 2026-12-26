import type { Metadata } from "next";
import Link from "next/link";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { helperAllowed } from "@/lib/brokers/helper";
import { schwabAllowed, schwabCallback, schwabConfigured } from "@/lib/brokers/schwab";
import { snaptradeConfigured } from "@/lib/brokers/snaptrade";
import { createClient } from "@/lib/supabase/server";
import { YourData } from "@/components/your-data";
import { NameForm } from "@/components/auth-forms";
import { AlertsManager } from "@/components/alerts-manager";
import { getFeatures } from "@/lib/features";
import { ChangeEmail, WeeklyEmail } from "@/components/weekly-email";
import { RobinhoodConnections, SchwabConnection, type Connection } from "@/components/robinhood-connections";

export const metadata: Metadata = { title: "Account" };
export const maxDuration = 60; // working out holdings from a long report takes a while

export default async function AccountPage({ searchParams }: PageProps<"/account">) {
  const user = await requireUser("/account");
  const { schwab, snaptrade } = await searchParams;
  const own = (await getFeatures()).member_plans;
  const text = (v: unknown) => (typeof v === "string" ? v : undefined);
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
      <Brokers user={user} returned={{ schwab: text(schwab), snaptrade: text(snaptrade) }} />
      {own && <ChangeEmail />}
      <WeeklyEmail />
      <AlertsManager plain={own} />
      <Data user={user} />
    </main>
  );
}

async function Data({ user }: { user: CurrentUser }) {
  const { data, error } = await (await createClient()).from("research_choices").select("joined, said_at").order("id", { ascending: false }).limit(1);
  return <YourData admin={user.role === "admin"} missing={!!error} joined={data?.[0]?.joined ? data[0].said_at as string : null} />;
}

async function Brokers({ user, returned }: { user: CurrentUser; returned: { schwab?: string; snaptrade?: string } }) {
  const db = await createClient();
  const day = (first: boolean) => db.from("imported_trades").select("traded_on").order("traded_on", { ascending: first }).limit(1);
  const [links, owned, trades, latest, held, typed] = await Promise.all([
    db.from("broker_connections").select("*"), // sign_in_by is missing until the Schwab migration is run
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
  const all = links.data as Connection[], schwab = all.find((c) => c.method === "schwab");
  return (
    <>
    <RobinhoodConnections
      connections={all.filter((c) => c.method !== "schwab")}
      stocks={{ snaptrade: count("snaptrade"), helper: count("helper"), csv: count("csv"), schwab: 0 }}
      span={trades.data?.[0] && latest.data?.[0] ? { from: trades.data[0].traded_on, to: latest.data[0].traded_on } : undefined}
      averages={averages}
      averagesNote={admin && typed.error ? "To correct average costs, run the broker averages migration in Supabase." : undefined}
      offer={{
        csv: !trades.error ? "ready" : admin ? "Not set up yet: run the broker transactions migration in Supabase." : "Not available yet.",
        helper: helperAllowed(user) ? "ready" : "Not available yet.",
        schwab: "",
        snaptrade: snaptradeConfigured() ? "ready" : "", // left out of the page until its keys are set
      }}
      helperNote={admin && process.env.ROBINHOOD_HELPER_FOR_MEMBERS !== "true" ? "Only you, the admin, can see this option for now." : undefined}
      returned={returned.snaptrade}
    />
    {/* Only the owner for now: Schwab's key for individuals does not cover anyone else's account. */}
    {(schwabAllowed(user) || schwab) && (
      <SchwabConnection
        c={schwab}
        stocks={count("schwab")}
        offer={schwabConfigured() ? "ready" : `Not set up yet: add SCHWAB_APP_KEY and SCHWAB_APP_SECRET in Vercel. The callback URL of your Schwab app must be ${schwabCallback()}`}
        returned={returned.schwab}
      />
    )}
    </>
  );
}
