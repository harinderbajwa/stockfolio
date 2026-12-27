"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { inviteUser, previewVisitorEmail, testEmail, updateRecord, updateScorecard } from "./actions";

/** Submit button that can ask for confirmation first and shows when it's working. */
export function ActionButton({ children, confirm, className }: { children: React.ReactNode; confirm?: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={className}
      disabled={pending}
      onClick={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {pending ? "Working…" : children}
    </button>
  );
}

export function InviteForm() {
  const [state, action, pending] = useActionState(inviteUser, undefined);
  return (
    <form action={action} className="form invite">
      <label>Email<input type="email" name="email" required /></label>
      <label>Name (optional)<input type="text" name="full_name" /></label>
      <button type="submit" className="primary" disabled={pending}>{pending ? "Sending…" : "Send invite"}</button>
      {state?.error && <p className="notice error" role="alert">{state.error}</p>}
      {state?.message && <p className="notice ok" role="status">{state.message}</p>}
    </form>
  );
}

export function ScorecardForm() {
  const [state, action, pending] = useActionState(updateScorecard, undefined);
  return (
    <form action={action} className="form">
      <div><button type="submit" disabled={pending}>{pending ? "Working…" : "Update the scorecard now"}</button></div>
      {state?.error && <p className="notice error" role="alert">{state.error}</p>}
      {state?.message && <p className="notice ok" role="status">{state.message}</p>}
    </form>
  );
}

export function TestEmailForm({ visitors }: { /** the Sunday email for visitors instead of the short test */ visitors?: boolean }) {
  const [state, action, pending] = useActionState(visitors ? previewVisitorEmail : testEmail, undefined);
  return (
    <form action={action} className="form">
      <div><button type="submit" disabled={pending}>{pending ? "Sending…" : visitors ? "Send me this week’s Sunday email" : "Send me a test email"}</button></div>
      {state?.error && <p className="notice error" role="alert">{state.error}</p>}
      {state?.message && <p className="notice ok" role="status">{state.message}</p>}
    </form>
  );
}

export function RecordForm() {
  const [state, action, pending] = useActionState(updateRecord, undefined);
  return (
    <form action={action} className="form">
      <div><button type="submit" disabled={pending}>{pending ? "Working, this takes a few minutes…" : "Update the record now"}</button></div>
      {state?.error && <p className="notice error" role="alert">{state.error}</p>}
      {state?.message && <p className="notice ok" role="status">{state.message}</p>}
    </form>
  );
}
