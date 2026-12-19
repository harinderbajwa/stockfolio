import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { deleteUser, setRole, setSuspended } from "./actions";
import { ActionButton, InviteForm } from "./admin-controls";
import styles from "./admin.module.css";

export const metadata: Metadata = { title: "Admin" };

type Row = {
  id: string;
  email: string;
  name: string | null;
  role: "user" | "admin";
  status: "Active" | "Awaiting confirmation" | "Suspended";
  created: string;
  lastSignIn: string | null;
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
      };
    })
    .sort((a, b) => (a.created < b.created ? 1 : -1));
  const weekAgo = now - 7 * 864e5;
  return { rows, joinedThisWeek: rows.filter((r) => new Date(r.created).getTime() > weekAgo).length };
}

export default async function AdminPage() {
  const me = await requireAdmin();
  const { rows, joinedThisWeek } = await loadUsers();
  const stats = [
    [rows.length, "Members"],
    [joinedThisWeek, "Joined in the last 7 days"],
    [rows.filter((r) => r.status === "Awaiting confirmation").length, "Awaiting email confirmation"],
    [rows.filter((r) => r.role === "admin").length, "Admins"],
  ] as const;

  return (
    <main className="wrap">
      <h1 className={styles.title}>Members</h1>
      <div className={styles.stats}>
        {stats.map(([n, label]) => (
          <div key={label}><b>{n}</b><span>{label}</span></div>
        ))}
      </div>

      <section className={`card ${styles.invite}`}>
        <h2>Invite someone</h2>
        <p className="muted">They get an email with a link to set a password. Anyone can also sign up from the home page.</p>
        <InviteForm />
      </section>

      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr><th>Member</th><th>Role</th><th>Status</th><th>Joined</th><th>Last sign-in</th><th><span className="sr-only">Actions</span></th></tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const self = r.id === me.id;
              const label = r.name || r.email;
              return (
                <tr key={r.id}>
                  <td><b>{r.name || "–"}</b><br /><span className="muted">{r.email}</span></td>
                  <td>{r.role === "admin" ? "Admin" : "Member"}</td>
                  <td className={r.status === "Suspended" ? "neg" : r.status === "Active" ? "" : "muted"}>{r.status}</td>
                  <td>{day(r.created)}</td>
                  <td>{day(r.lastSignIn)}</td>
                  <td>
                    <div className={styles.actions}>
                    {self ? (
                      <span className="muted">You</span>
                    ) : (
                      <>
                        <form action={setRole}>
                          <input type="hidden" name="id" value={r.id} />
                          <input type="hidden" name="role" value={r.role === "admin" ? "user" : "admin"} />
                          <ActionButton>{r.role === "admin" ? "Remove admin" : "Make admin"}</ActionButton>
                        </form>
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
    </main>
  );
}
