import type { Metadata } from "next";
import Link from "next/link";
import { getAgreements } from "@/lib/agree";
import { requireAdmin } from "@/lib/auth";
import { PLACES } from "@/lib/terms";
import styles from "../admin.module.css";

export const metadata: Metadata = { title: "Agreements" };

const time = (iso: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "medium", timeZone: "UTC" });

export default async function AgreementsPage() {
  await requireAdmin();
  const records = await getAgreements();
  const wordings = [...new Map((records ?? []).map((r) => [r.version + r.wording, r])).values()];

  return (
    <main className="wrap">
      <p className={styles.title}><Link href="/admin">‹ Admin</Link></p>
      <h1>Who agreed</h1>
      <p className="muted">Everyone who ticked “I have read this and agree”. The site can&apos;t change or delete a record, and it stays here when the account is deleted.</p>
      {!records ? (
        <p className="notice error">This list isn&apos;t set up yet. Run <code>supabase/migrations/20261225100000_agreements.sql</code> in the Supabase SQL Editor. People who agree before that are added when you run it, unless their account was deleted.</p>
      ) : !records.length ? <p className="notice">Nobody has agreed yet.</p> : (
        <>
          {/* A plain link: this is a file, not a page. */}
          <p><a href="/admin/agreements/download" className="btn" download>Download as a spreadsheet (CSV)</a></p>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th>Person</th><th>Agreed (UTC)</th><th>Where</th><th>Version of the text</th></tr></thead>
              <tbody>
                {records.map((r) => (
                  <tr key={r.id}>
                    <td><b>{r.full_name || "–"}</b><br /><span className="muted">{r.email}</span></td>
                    <td>{time(r.agreed_at)}</td>
                    <td>{r.place ? PLACES[r.place] : "–"}</td>
                    <td>{r.version}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h2 className={styles.section}>What they agreed to</h2>
          {wordings.map((r) => <p key={r.id} style={{ whiteSpace: "pre-line" }}><b>Version {r.version}</b><br />{r.wording}</p>)}
        </>
      )}
    </main>
  );
}
