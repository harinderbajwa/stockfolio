"use client";

import { useActionState } from "react";
import { ActionForm } from "@/components/auth-forms";
import styles from "../home.module.css";
import { askSunday } from "./sunday-actions";

/** One field: where to send the free Sunday email. */
export function SundayForm() {
  const [state, action, pending] = useActionState(askSunday, undefined);
  if (state?.sent) return <p className={styles.sent} role="status"><b>Look in your inbox.</b> Click the link we sent you, and the email starts next Sunday.</p>;
  return (
    <ActionForm action={action}>
      <label>
        <span className="sr-only">Your email address</span>
        <input type="email" name="email" autoComplete="email" placeholder="you@example.com" maxLength={254} required />
      </label>
      <label className={styles.trap} aria-hidden="true">Website<input type="text" name="website" tabIndex={-1} autoComplete="off" /></label>
      <button type="submit" className="primary" disabled={pending}>{pending ? "Sending…" : "Send it to me"}</button>
      {state?.error && <p className="notice error" role="alert">{state.error}</p>}
    </ActionForm>
  );
}
