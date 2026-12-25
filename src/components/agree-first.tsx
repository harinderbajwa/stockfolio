"use client";

import { ActionForm, AgreeBox, Notice } from "@/components/auth-forms";
import { agree } from "@/app/(auth)/actions";
import { useActionState } from "react";

/**
 * Shown in place of a page with signals until the member has agreed to the current wording: people who joined
 * before it existed, people who were invited, and everyone after it changes. The address stays the same, so
 * the page they wanted opens once they agree.
 */
export function AgreeFirst() {
  const [state, action, pending] = useActionState(agree, undefined);
  return (
    <main className="narrow">
      <h1>Before you go on</h1>
      <ActionForm action={action} className="form">
        <Notice state={state} />
        <AgreeBox />
        <button type="submit" className="primary" disabled={pending}>{pending ? "Saving…" : "Continue"}</button>
      </ActionForm>
    </main>
  );
}
