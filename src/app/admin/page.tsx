import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { agreements, TERMS_VERSION } from "@/lib/terms";
import { checkEmails } from "@/lib/alerts/check";
import { createAdminClient } from "@/lib/supabase/admin";
import { getFeatureRows, getFeatures } from "@/lib/features";
import { deleteUser, setFeature, setLayout, setSuspended } from "./actions";
import { ActionButton, InviteForm, ScorecardForm, TestEmailForm } from "./admin-controls";
import styles from "./admin.module.css";

export const metadata: Metadata = { title: "Admin" };

const LAYOUTS = [
  { id: "new", name: "New: answer on top", text: "What to do comes first, in color. Everything else is one tap away in tabs, and the menu is a slim bar." },
  { id: "old", name: "Previous: everything on one page", text: "The signal beside the chart, and every part of the page below it." },
];

const VERSIONS = [
  { on: true, name: "Members write their own plans", text: "Charts, Portfolio, Events and emails say what a stock did, the same for everyone. Each member writes why they own it and what we should watch." },
  { on: false, name: "Signals that say what to do", text: "The earlier version, with “Hold”, “Wait, do not buy yet” and “Help me decide”. Plans stay saved, but nobody sees them or gets emails about them." },
];

type Row = {
  id: string;
  email: string;
  name: string | null;
  role: "user" | "admin";
  status: "Active" | "Awaiting confirmation" | "Suspended";
  created: string;
  lastSignIn: string | null;
  /** When they agreed to the current "not advice" wording. */
  agreed: string | null;
};

const day = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "–";

async function loadUsers(): Promise<{ rows: Row[]; joinedThisWeek: number }> {
  const admin = createAdminClient();
  const users = [];
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    users.push(...data.users);
    if (data.users.length < 1000) break;
  }
  const { data: profiles } = await admin.from("profiles").select("id, full_name, role");
  const byId = new Map((profiles ?? []).map((p) => [p.id as string, p]));
  const now = Date.now();

  const rows = users
    .map((u): Row => {
      const p = byId.get(u.id);
      const banned = u.banned_until && new Date(u.banned_until).getTime() > now;
      return {
        id: u.id,
        email: u.email ?? "",
        name: (p?.full_name as string | null) ?? (u.user_metadata?.full_name as string | undefined) ?? null,
        role: p?.role === "admin" ? "admin" : "user",
        status: banned ? "Suspended" : u.email_confirmed_at ? "Active" : "Awaiting confirmation",
        created: u.created_at,
        lastSignIn: u.last_sign_in_at ?? null,
        agreed: agreements(u.app_metadata?.terms).find((x) => x.version === TERMS_VERSION)?.at ?? null,
      };
    })
    .sort((a, b) => (a.created < b.created ? 1 : -1));
  const weekAgo = now - 7 * 864e5;
  return { rows, joinedThisWeek: rows.filter((r) => new Date(r.created).getTime() > weekAgo).length };
}

export default async function AdminPage() {
  const me = await requireAdmin();
  const [{ rows, joinedThisWeek }, switches, { new_layout, member_plans }, emails] = await Promise.all([loadUsers(), getFeatureRows(), getFeatures(), checkEmails(me.id)]);
  const features = switches.filter((f) => f.key !== "new_layout" && f.key !== "member_plans"); // they have their own parts, above the others
  const stats = [
    [rows.length, "Members"],
    [joinedThisWeek, "Joined in the last 7 days"],
    [rows.filter((r) => r.status === "Awaiting confirmation").length, "Awaiting email confirmation"],
    [rows.filter((r) => r.status === "Suspended").length, "Suspended"],
  ] as const;

  return (
    <main className="wrap">
      <h1 className={styles.title}>Admin</h1>
      <p className="muted">Only you, the site owner, can see this page.</p>
      <p><Link href="/admin/outlooks">Outlook filings</Link>: see which company announcements the outlook parser reads badly or is unsure about.</p>
      <p><Link href="/admin/rules">Signal rules</Link>: see how every signal is decided, and review the rules.</p>
      <p><Link href="/admin/agreements">Who agreed</Link>: the record of everyone who accepted the “not advice” wording, with the exact text.</p>
      <p><Link href="/admin/record">Daily record</Link>: everything we work out for every stock, each day, and how far off it was.</p>
      <h2 className={styles.section} data-part="Members">Members</h2>
      <div className={styles.stats}>
        {stats.map(([n, label]) => (
          <div key={label}><b>{n}</b><span>{label}</span></div>
        ))}
      </div>

      <section className={`card ${styles.invite}`}>
        <h2>Invite someone</h2>
        <p className="muted">
          They get an email with a link to set a password.{" "}
          {features.find((f) => f.key === "signups")?.enabled === false ? "New sign-ups are off, so this is the only way in." : "Anyone can also sign up from the home page."}
        </p>
        <InviteForm />
      </section>

      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr><th>Member</th><th>Role</th><th>Status</th><th>Joined</th><th>Last sign-in</th><th>Agreed to wording</th><th><span className="sr-only">Actions</span></th></tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const self = r.id === me.id;
              const label = r.name || r.email;
              return (
                <tr key={r.id}>
                  <td><b>{r.name || "–"}</b><br /><span className="muted">{r.email}</span></td>
                  <td>{r.role === "admin" ? "Owner" : "Member"}</td>
                  <td className={r.status === "Suspended" ? "neg" : r.status === "Active" ? "" : "muted"}>{r.status}</td>
                  <td>{day(r.created)}</td>
                  <td>{day(r.lastSignIn)}</td>
                  <td>{r.agreed ? day(r.agreed) : <span className="muted">Not yet</span>}</td>
                  <td>
                    <div className={styles.actions}>
                    {self ? (
                      <span className="muted">You</span>
                    ) : (
                      <>
                        <form action={setSuspended}>
                          <input type="hidden" name="id" value={r.id} />
                          <input type="hidden" name="suspend" value={r.status === "Suspended" ? "0" : "1"} />
                          <ActionButton confirm={r.status === "Suspended" ? undefined : `Suspend ${label}? They won't be able to sign in until you restore them.`}>
                            {r.status === "Suspended" ? "Restore" : "Suspend"}
                          </ActionButton>
                        </form>
                        <form action={deleteUser}>
                          <input type="hidden" name="id" value={r.id} />
                          <ActionButton className="danger" confirm={`Delete ${label}'s account for good? This can't be undone.`}>Delete</ActionButton>
                        </form>
                      </>
                    )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h2 className={styles.section} data-part="Emails" id="emails">Emails</h2>
      <p className="muted">What has to be in place before an alert or reminder reaches you.</p>
      <ul className={styles.steps}>
        {emails.map((s) => (
          <li key={s.name}>
            <span className={s.ok ? "pos" : s.ok === false ? "neg" : "muted"}><span aria-hidden="true">{s.ok ? "✓" : s.ok === false ? "✕" : "–"}</span><span className="sr-only">{s.ok ? "Fine: " : s.ok === false ? "Needs you: " : "Note: "}</span></span>
            <b>{s.name}</b><span>{s.text}</span>
          </li>
        ))}
      </ul>
      <TestEmailForm />

      <h2 className={styles.section} data-part="Scorecard">Scorecard</h2>
      <p className="muted">
        New price ranges are saved once a week and checked every weekday after the market closes. See the <Link href="/scorecard">public scorecard</Link>. You can also run that job now, while the market is closed.
      </p>
      <ScorecardForm />

      <h2 className={styles.section} data-part="Version">Version</h2>
      <p className="muted">What everyone sees, you included. You can switch at any time; pages that are already open change when they are reloaded.</p>
      {!switches.some((f) => f.key === "member_plans") ? <p className="notice">Members’ own plans are not set up yet: run <code>supabase/migrations/20261226100000_member_plans.sql</code> in Supabase. Until then the version with signals runs.</p> : (
        <ul className={styles.features}>
          {VERSIONS.map((x) => (
            <li key={x.name}>
              <div>
                <b>{x.name}</b> {member_plans === x.on && <span className="pos">Running now</span>}
                <br />
                <span className="muted">{x.text}</span>
              </div>
              {member_plans !== x.on && (
                <form action={setFeature}>
                  <input type="hidden" name="key" value="member_plans" />
                  <input type="hidden" name="enabled" value={x.on ? "1" : "0"} />
                  <ActionButton className="primary">Run this one</ActionButton>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}

      <h2 className={styles.section} data-part="Layout">Layout</h2>
      <p className="muted">{member_plans && "This is about the version with signals, and about the menu. "}Which version of Charts, Portfolio and the menu everyone sees. Both have the same features and information. You can switch at any time; pages that are already open change when they are reloaded.</p>
      <ul className={styles.features}>
        {LAYOUTS.map((x) => (
          <li key={x.id}>
            <div>
              <b>{x.name}</b> {new_layout === (x.id === "new") && <span className="pos">Running now</span>}
              <br />
              <span className="muted">{x.text}</span>
            </div>
            {new_layout !== (x.id === "new") && (
              <form action={setLayout}>
                <input type="hidden" name="layout" value={x.id} />
                <ActionButton className="primary">Run this one</ActionButton>
              </form>
            )}
          </li>
        ))}
      </ul>

      <h2 className={styles.section} data-part="Features">Features</h2>
      <p className="muted">Switch parts of the app on or off for everyone. Changes apply straight away.</p>
      {features.length === 0 ? (
        <p className="notice error">Feature switches aren&apos;t set up yet. Run the second SQL file from the README in Supabase.</p>
      ) : (
        <ul className={styles.features}>
          {features.map((f) => (
            <li key={f.key}>
              <div>
                <b>{f.label}</b> <span className={f.enabled ? "pos" : "muted"}>{f.enabled ? "On" : "Off"}</span>
                <br />
                <span className="muted">{f.description}</span>
              </div>
              <form action={setFeature}>
                <input type="hidden" name="key" value={f.key} />
                <input type="hidden" name="enabled" value={f.enabled ? "0" : "1"} />
                <ActionButton className={f.enabled ? undefined : "primary"}>{f.enabled ? "Turn off" : "Turn on"}</ActionButton>
              </form>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
