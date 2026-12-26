"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type State = { on: boolean; sent: string | null; /** the site can send email */ works: boolean; missing: boolean };

function useEmail(table: "weekly_emails" | "change_emails") {
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    Promise.all([
      createClient().from(table).select("enabled, sent_at").maybeSingle(),
      fetch("/api/alerts/status").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([{ data, error }, status]) => {
      if (!live) return;
      setFailed(!!error);
      setState({ on: !!data?.enabled, sent: data?.sent_at ?? null, works: status?.email !== false, missing: !!error && ["42P01", "PGRST205"].includes(error.code) });
    });
    return () => { live = false; };
  }, [table]);
  async function turn(on: boolean) {
    setBusy(true);
    const { error } = await createClient().from(table).upsert({ enabled: on }, { onConflict: "user_id" });
    setBusy(false);
    setFailed(!!error);
    if (!error) setState((s) => s && { ...s, on });
  }
  return { state, busy, failed, turn };
}

const SAMPLE = <a href="/api/portfolio/week" target="_blank" rel="noopener">See this week&apos;s</a>;

/** The switch for the weekly email, on the account page. */
export function WeeklyEmail() {
  const { state, busy, failed, turn } = useEmail("weekly_emails");
  return (
    <section id="weekly" data-part="Weekly email">
      <h2>Weekly email</h2>
      <p className="muted">Every Saturday: what changed for the stocks you own, what is coming up, and whether anything needs your attention. {SAMPLE}</p>
      {!state ? <p className="muted">Loading…</p> : state.missing ? <p className="notice error" role="alert">Not set up yet: run the weekly emails migration in Supabase.</p> : (
        <>
          <p>
            {state.on ? <><b>On.</b> {state.sent ? `Last sent ${new Date(state.sent).toLocaleDateString(undefined, { month: "short", day: "numeric" })}. ` : "Your first one comes on Saturday. "}</> : null}
            <button type="button" disabled={busy} onClick={() => turn(!state.on)}>{state.on ? "Turn off" : "Email me every Saturday"}</button>
          </p>
          {!state.works && <p className="notice">This site cannot send email yet, so nothing will arrive until that is set up.</p>}
          {failed && <p className="notice error" role="alert">That did not work. Try again.</p>}
        </>
      )}
    </section>
  );
}

const EXAMPLE = <a href="/api/portfolio/since" target="_blank" rel="noopener">See an example</a>;

/** The switch for the morning email about what changed, on the account page. */
export function ChangeEmail() {
  const { state, busy, failed, turn } = useEmail("change_emails");
  return (
    <section id="changes" data-part="Morning email">
      <h2>Morning email</h2>
      <p className="muted">Comes only when something important changed in your stocks, at most once a day. {EXAMPLE}</p>
      {!state ? <p className="muted">Loading…</p> : state.missing ? <p className="notice error" role="alert">Not set up yet: run the change emails migration in Supabase.</p> : (
        <>
          <p>
            {state.on ? <><b>On.</b> {state.sent ? `Last sent ${new Date(state.sent).toLocaleDateString(undefined, { month: "short", day: "numeric" })}. ` : "None sent yet. "}</> : null}
            <button type="button" disabled={busy} onClick={() => turn(!state.on)}>{state.on ? "Turn off" : "Email me when something changed"}</button>
          </p>
          {!state.works && <p className="notice">This site cannot send email yet, so nothing will arrive until that is set up.</p>}
          {failed && <p className="notice error" role="alert">That did not work. Try again.</p>}
        </>
      )}
    </section>
  );
}

/** One line under "What changed" for members who do not get the morning email. */
export function ChangeOffer() {
  const { state, busy, failed, turn } = useEmail("change_emails");
  const [done, setDone] = useState(false);
  if (!state || state.missing || !state.works || (state.on && !done)) return null;
  return (
    <p className="notice" style={{ marginTop: 20 }} role={done ? "status" : undefined}>
      {state.on ? <>Done. We write only when something changed. <a href="/account#changes">Change it</a></>
        : <>Get this by email, only on mornings when something changed. {EXAMPLE} <button type="button" disabled={busy} onClick={() => { setDone(true); turn(true); }}>Email me</button>{failed && " That did not work. Try again."}</>}
    </p>
  );
}

/** One line on the portfolio page for members who do not get the email. Nothing when it is on or not available. */
export function WeeklyOffer() {
  const { state, busy, failed, turn } = useEmail("weekly_emails");
  const [done, setDone] = useState(false);
  if (!state || state.missing || !state.works || (state.on && !done)) return null;
  return (
    <p className="notice" style={{ marginTop: 20 }} role={done ? "status" : undefined}>
      {state.on ? <>Done. Your first one comes on Saturday. <a href="/account#weekly">Change it</a></>
        : <>Get this by email every Saturday, with what changed and what is coming up. {SAMPLE} <button type="button" disabled={busy} onClick={() => { setDone(true); turn(true); }}>Email me</button>{failed && " That did not work. Try again."}</>}
    </p>
  );
}
