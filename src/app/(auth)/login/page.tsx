import type { Metadata } from "next";
import { LoginForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Log in" };

const ERRORS: Record<string, string> = {
  link: "That link has expired or was already used. Log in, or request a new link.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, error, deleted } = await searchParams;
  const message = typeof error === "string" ? ERRORS[error] ?? ERRORS.link : null;
  return (
    <main className="narrow">
      <h1>Log in</h1>
      {message && <p className="notice error" role="alert">{message}</p>}
      {deleted === "1" && <p className="notice ok" role="status">Your account, plans and trades are deleted.</p>}
      <LoginForm next={typeof next === "string" ? next : undefined} />
    </main>
  );
}
