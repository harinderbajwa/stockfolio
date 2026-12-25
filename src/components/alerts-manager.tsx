"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { roleById } from "@/lib/chart-rules/ladder";

type Alert = { id: string; symbol: string; role: string; notify_forming: boolean; enabled: boolean; last_sent_at: string | null };

const SMALL = { minHeight: 32, padding: "0 10px", fontSize: 13 };
const COLS = "id, symbol, role, notify_forming, enabled, last_sent_at";

type Picked = { id: string; symbol: string; price: number; sent_at: string | null };

/** Prices picked in "Help me decide" on Charts, each good for one email. Nothing is shown without any. */
function PickedPrices() {
  const [rows, setRows] = useState<Picked[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    createClient().from("price_alerts").select("id, symbol, price, sent_at").order("symbol").then(({ data }) => { if (live && data) setRows(data as Picked[]); });
    return () => { live = false; };
  }, []);
  async function remove(id: string) {
    const { error } = await createClient().from("price_alerts").delete().eq("id", id);
    setFailed(!!error);
    if (!error) setRows((r) => r.filter((x) => x.id !== id));
  }
  if (!rows.length) return null;
  return (
    <>
      <h3>Prices you picked</h3>
      <p className="muted">One email when the stock falls to your price.</p>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, fontSize: 14 }}>
        {rows.map((a) => (
          <li key={a.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "4px 0" }}>
            <Link href={`/charts#${a.symbol}`}><b>{a.symbol}</b></Link>
            <span>{new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(a.price)}</span>
            <span className="muted" style={{ flex: 1 }}>{a.sent_at ? `Emailed ${new Date(a.sent_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : "Waiting"}</span>
            <button type="button" style={SMALL} className="danger" onClick={() => remove(a.id)} aria-label={`Delete the ${a.symbol} price`}>Delete</button>
          </li>
        ))}
      </ul>
      {failed && <p className="notice error" role="alert">Could not delete that. Try again.</p>}
    </>
  );
}

type Plan = { id: string; symbol: string; parts_done: number; next_on: string; sent_at: string | null };

/** "Buy in parts" plans started on Charts. Nothing is shown without any. */
function BuyPlans() {
  const [rows, setRows] = useState<Plan[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    createClient().from("buy_plans").select("id, symbol, parts_done, next_on, sent_at").order("symbol").then(({ data }) => { if (live && data) setRows(data as Plan[]); });
    return () => { live = false; };
  }, []);
  async function stop(id: string) {
    const { error } = await createClient().from("buy_plans").delete().eq("id", id);
    setFailed(!!error);
    if (!error) setRows((r) => r.filter((x) => x.id !== id));
  }
  if (!rows.length) return null;
  return (
    <>
      <h3>Buying in parts</h3>
      <p className="muted">One email when the next part is due.</p>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, fontSize: 14 }}>
        {rows.map((a) => (
          <li key={a.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "4px 0" }}>
            <Link href={`/charts?parts=1#${a.symbol}`}><b>{a.symbol}</b></Link>
            <span>{a.parts_done} of 3 bought</span>
            <span className="muted" style={{ flex: 1 }}>{a.sent_at ? `Time for part ${a.parts_done + 1}` : `Next ${new Date(`${a.next_on}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`}</span>
            <button type="button" style={SMALL} className="danger" onClick={() => stop(a.id)} aria-label={`Stop the ${a.symbol} plan`}>Stop</button>
          </li>
        ))}
      </ul>
      {failed && <p className="notice error" role="alert">Could not stop that. Try again.</p>}
    </>
  );
}

/** The member's email alerts, on the account page. */
export function AlertsManager({ plain }: { /** members write their own plans, so alerts say what a price did */ plain: boolean }) {
  const [rows, setRows] = useState<Alert[] | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    createClient()
      .from("alerts")
      .select(COLS)
      .order("symbol")
      .then(({ data, error }) => {
        if (!live) return;
        if (error) setMsg(/PGRST205|42P01/.test(error.code ?? "") ? "Alerts are not set up yet: run the alerts migration in Supabase." : "Could not load your alerts.");
        setRows((data as Alert[]) ?? []);
      });
    return () => { live = false; };
  }, []);

  async function change(a: Alert, patch: Partial<Pick<Alert, "enabled" | "notify_forming">> | null) {
    setBusy(true);
    setMsg("");
    const db = createClient().from("alerts");
    if (patch) {
      const { data, error } = await db.update(patch).eq("id", a.id).select(COLS).single();
      if (error) setMsg("Could not save that change. Try again.");
      else setRows((r) => r!.map((x) => (x.id === a.id ? (data as Alert) : x)));
    } else {
      const { error } = await db.delete().eq("id", a.id);
      if (error) setMsg("Could not delete that alert. Try again.");
      else setRows((r) => r!.filter((x) => x.id !== a.id));
    }
    setBusy(false);
  }

  return (
    <section id="alerts" data-part="Email alerts">
      <h2>Email alerts</h2>
      <p className="muted">
        {plain ? <>To hear when something you care about happens, write it in your plan for that stock on <Link href="/charts">Charts</Link>. Alerts you turned on earlier are listed here. They now say what the price did, not what to do.</>
          : <>You get an email when a stock you chose turns into a buy signal or a warning for your trading role. Turn alerts on from the
            Trade signal card on <Link href="/charts">Charts</Link>.</>}
      </p>
      {rows === null ? (
        <p className="muted">Loading…</p>
      ) : rows.length === 0 ? (
        !msg && <p className="muted">No alerts yet.</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead>
            <tr><th align="left">Stock</th><th align="left">Role</th><th align="left" title="Also email when a setup starts forming">Forming</th><th align="left">Last email</th><th /></tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id} style={{ opacity: a.enabled ? 1 : 0.6 }}>
                <td><Link href={`/charts?role=${a.role}#${a.symbol}`}><b>{a.symbol}</b></Link></td>
                <td>{roleById[a.role]?.name ?? a.role}</td>
                <td>
                  <input type="checkbox" aria-label={`Also email when a ${a.symbol} setup starts forming`} checked={a.notify_forming}
                    disabled={busy} onChange={(e) => change(a, { notify_forming: e.target.checked })} />
                </td>
                <td className="muted">{a.last_sent_at ? new Date(a.last_sent_at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "None yet"}</td>
                <td style={{ whiteSpace: "nowrap", textAlign: "right" }}>
                  <button type="button" style={SMALL} disabled={busy} onClick={() => change(a, { enabled: !a.enabled })}>{a.enabled ? "Pause" : "Resume"}</button>{" "}
                  <button type="button" style={SMALL} className="danger" disabled={busy} onClick={() => change(a, null)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
      {msg && <p className="notice error" role="alert">{msg}</p>}
      <PickedPrices />
      <BuyPlans />
    </section>
  );
}
