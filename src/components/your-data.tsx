"use client";

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { chooseResearch, deleteAccount } from "@/app/account/data-actions";
import { RESEARCH } from "@/lib/privacy";

/** "Your data" on the account page: the optional yes to research, a copy of everything, and deleting it all. */
export function YourData({ joined, missing, admin }: { /** since when they take part, or null */ joined: string | null; missing: boolean; admin: boolean }) {
  const [busy, start] = useTransition(), [failed, setFailed] = useState(false), [sure, setSure] = useState(false);
  const [state, remove, deleting] = useActionState(deleteAccount, undefined);
  return (
    <section id="data" data-part="Your data">
      <h2>Your data</h2>
      <p className="muted">We never sell it. <Link href="/privacy">What we keep, and who can see it</Link></p>

      <h3>Help with research <small className="muted">Optional</small></h3>
      <p>{RESEARCH}</p>
      {missing ? <p className="muted">Not available yet, so nobody takes part.</p> : (
        <p>
          {joined && <><b>You take part</b> since {new Date(joined).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}. </>}
          <button type="button" disabled={busy} onClick={() => start(async () => setFailed(!(await chooseResearch(!joined).catch(() => false))))}>{joined ? "Stop" : "Yes, count mine"}</button>
        </p>
      )}
      {failed && <p className="notice error" role="alert">That was not saved. Try again.</p>}

      <h3>A copy of everything</h3>
      {/* A plain link: this is a file, not a page. */}
      <p><a href="/account/data" className="btn" download>Download my data</a></p>

      <h3>Delete my account</h3>
      {admin ? <p className="muted">Members delete their own account here. Yours runs the site, so it can’t be deleted.</p> : !sure ? (
        <p><button type="button" className="danger" onClick={() => setSure(true)}>Delete my account</button></p>
      ) : (
        <form action={remove} className="form">
          <p>This deletes your plans, reasons, trades, holdings and broker connections at once. It can’t be undone. Only the record that you agreed to our terms stays.</p>
          <label>Your password<input name="password" type="password" autoComplete="current-password" required /></label>
          {state?.error && <p className="notice error" role="alert">{state.error}</p>}
          <p><button type="submit" className="danger" disabled={deleting}>{deleting ? "Deleting…" : "Yes, delete everything"}</button> <button type="button" disabled={deleting} onClick={() => setSure(false)}>Keep my account</button></p>
        </form>
      )}
    </section>
  );
}
