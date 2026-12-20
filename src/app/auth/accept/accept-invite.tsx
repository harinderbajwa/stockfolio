"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Admin invites made with Supabase's default email template put the session in
 * the URL fragment (#access_token=…), which only the browser can read. Store it,
 * then send the new member on to choose a password.
 */
export function AcceptInvite() {
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const access_token = hash.get("access_token");
    const refresh_token = hash.get("refresh_token");
    history.replaceState(null, "", window.location.pathname);

    if (!access_token || !refresh_token) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reading the URL fragment is only possible here
      setError(hash.get("error_description") ?? "This invite link is missing its sign-in details.");
      return;
    }
    createClient()
      .auth.setSession({ access_token, refresh_token })
      .then(({ error }) => {
        if (error) setError(error.message);
        else window.location.replace("/account/password");
      });
  }, []);

  if (error) {
    return (
      <>
        <p className="notice error" role="alert">That invite link didn&apos;t work: {error}</p>
        <p>Ask the admin for a new invite, or <Link href="/forgot-password">reset your password</Link> if you already set one.</p>
      </>
    );
  }
  return <p className="muted">Signing you in…</p>;
}
