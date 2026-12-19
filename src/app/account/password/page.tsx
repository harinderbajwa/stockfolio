import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { PasswordForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Set password" };

export default async function PasswordPage() {
  const user = await requireUser("/account/password");
  return (
    <main className="narrow">
      <h1>Set your password</h1>
      <p className="muted">For {user.email}.</p>
      <PasswordForm />
    </main>
  );
}
