"use client";

import Link from "next/link";
import { startTransition, useActionState, type ComponentProps } from "react";
import {
  requestPasswordReset,
  signIn,
  signUp,
  updateName,
  updatePassword,
  type FormState,
} from "@/app/(auth)/actions";
import { TERMS, TERMS_VERSION } from "@/lib/terms";

/**
 * A form that submits to a server action without React's automatic reset,
 * so what the user typed stays put when the action returns an error.
 */
export function ActionForm({ action, ...props }: Omit<ComponentProps<"form">, "action" | "onSubmit"> & { action: (data: FormData) => void }) {
  return (
    <form
      {...props}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
    />
  );
}

export function Notice({ state }: { state: FormState }) {
  if (state?.error) return <p className="notice error" role="alert">{state.error}</p>;
  if (state?.message) return <p className="notice ok" role="status">{state.message}</p>;
  return null;
}

/** The full wording: not advice, and what we save and the box to tick under it. */
export function AgreeBox() {
  return (
    <div className="agree">
      <p id="terms" style={{ whiteSpace: "pre-line" }}>{TERMS}</p>
      <p><Link href="/privacy" target="_blank">How we handle your data</Link></p>
      <label><input type="checkbox" name="agree" value={TERMS_VERSION} aria-describedby="terms" required /> I have read this and agree</label>
    </div>
  );
}

export function SignUpForm() {
  const [state, action, pending] = useActionState(signUp, undefined);
  if (state?.message) return <Notice state={state} />;
  return (
    <ActionForm action={action} className="form">
      <Notice state={state} />
      <label>Name<input type="text" name="full_name" autoComplete="name" required /></label>
      <label>Email<input type="email" name="email" autoComplete="email" required /></label>
      <label>
        Password
        <input type="password" name="password" autoComplete="new-password" minLength={8} required />
        <span className="hint">At least 8 characters.</span>
      </label>
      <AgreeBox />
      <button type="submit" className="primary" disabled={pending}>{pending ? "Creating account…" : "Create account"}</button>
      <p className="muted">Already a member? <Link href="/login">Log in</Link></p>
    </ActionForm>
  );
}

export function LoginForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState(signIn, undefined);
  return (
    <ActionForm action={action} className="form">
      <Notice state={state} />
      <input type="hidden" name="next" value={next ?? ""} />
      <label>Email<input type="email" name="email" autoComplete="email" required /></label>
      <label>Password<input type="password" name="password" autoComplete="current-password" required /></label>
      <button type="submit" className="primary" disabled={pending}>{pending ? "Logging in…" : "Log in"}</button>
      <p className="muted">
        <Link href="/forgot-password">Forgot your password?</Link> · New here? <Link href="/signup">Create an account</Link>
      </p>
    </ActionForm>
  );
}

export function ForgotPasswordForm() {
  const [state, action, pending] = useActionState(requestPasswordReset, undefined);
  return (
    <ActionForm action={action} className="form">
      <Notice state={state} />
      <label>Email<input type="email" name="email" autoComplete="email" required /></label>
      <button type="submit" className="primary" disabled={pending}>{pending ? "Sending…" : "Send reset link"}</button>
      <p className="muted"><Link href="/login">Back to log in</Link></p>
    </ActionForm>
  );
}

export function PasswordForm() {
  const [state, action, pending] = useActionState(updatePassword, undefined);
  return (
    <ActionForm action={action} className="form">
      <Notice state={state} />
      <label>New password<input type="password" name="password" autoComplete="new-password" minLength={8} required /></label>
      <label>Repeat it<input type="password" name="confirm" autoComplete="new-password" minLength={8} required /></label>
      <button type="submit" className="primary" disabled={pending}>{pending ? "Saving…" : "Save password"}</button>
    </ActionForm>
  );
}

export function NameForm({ fullName }: { fullName: string }) {
  const [state, action, pending] = useActionState(updateName, undefined);
  return (
    <ActionForm action={action} className="form">
      <Notice state={state} />
      <label>Name<input type="text" name="full_name" defaultValue={fullName} autoComplete="name" required /></label>
      <button type="submit" disabled={pending}>{pending ? "Saving…" : "Save name"}</button>
    </ActionForm>
  );
}
