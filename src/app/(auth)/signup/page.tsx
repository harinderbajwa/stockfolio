import type { Metadata } from "next";
import { SignUpForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Create account" };

export default function SignUpPage() {
  return (
    <main className="narrow">
      <h1>Create your account</h1>
      <p className="muted">Stockfolio is for members. Sign up to open the charts.</p>
      <SignUpForm />
    </main>
  );
}
