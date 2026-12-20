import type { Metadata } from "next";
import Link from "next/link";
import { SignUpForm } from "@/components/auth-forms";
import { getFeatures } from "@/lib/features";

export const metadata: Metadata = { title: "Create account" };

export default async function SignUpPage() {
  const { signups } = await getFeatures();
  if (!signups) {
    return (
      <main className="narrow">
        <h1>Sign-ups are closed</h1>
        <p className="muted">Stockfolio is invite-only right now. If you have an invite, open the link in your email.</p>
        <p>Already a member? <Link href="/login">Log in</Link></p>
      </main>
    );
  }
  return (
    <main className="narrow">
      <h1>Create your account</h1>
      <p className="muted">Stockfolio is for members. Sign up to open the charts.</p>
      <SignUpForm />
    </main>
  );
}
