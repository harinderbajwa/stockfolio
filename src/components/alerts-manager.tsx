"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { roleById } from "@/lib/chart-rules/ladder";

type Alert = { id: string; symbol: string; role: string; notify_forming: boolean; enabled: boolean; last_sent_at: string | null };

const SMALL = { minHeight: 32, padding: "0 10px", fontSize: 13 };
const COLS = "id, symbol, role, notify_forming, enabled, last_sent_at";

/** The member's email alerts, on the account page. */
export function AlertsManager() {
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
    <section id="alerts" style={{ marginTop: 32 }}>
      <h2>Email alerts</h2>
      <p className="muted">
        You get an email when a stock you chose turns into a buy signal or a warning for your trading role. Turn alerts on from the
        Trade signal card on <Link href="/charts">Charts</Link>.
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
    </section>
  );
}
