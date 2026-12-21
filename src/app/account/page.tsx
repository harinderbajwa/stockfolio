import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { NameForm } from "@/components/auth-forms";
import { AlertsManager } from "@/components/alerts-manager";

export const metadata: Metadata = { title: "Account" };

export default async function AccountPage() {
  const user = await requireUser("/account");
  return (
    <main className="narrow">
      <h1>Your account</h1>
      <p className="muted">
        Signed in as <b>{user.email}</b>{user.role === "admin" ? " · admin" : ""}
      </p>
      <NameForm fullName={user.fullName ?? ""} />
      <p><Link href="/account/password">Change your password</Link></p>
      <AlertsManager />
    </main>
  );
}
