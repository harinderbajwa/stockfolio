import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Reset password" };

export default function ForgotPasswordPage() {
  return (
    <main className="narrow">
      <h1>Reset your password</h1>
      <p className="muted">We&apos;ll email you a link to choose a new one.</p>
      <ForgotPasswordForm />
    </main>
  );
}
