"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  connectSnaptrade, disconnect, makeActive, refreshAccount, saveSettings, setUpHelper, startSchwab, updateNow, type Method, type Result,
} from "@/app/account/connections";
import { EVERY } from "@/lib/brokers/holdings";
import { AverageCosts, type AverageCost } from "./average-costs";
import { longDay, TradesUpload } from "./trades-upload";
import styles from "./robinhood-connections.module.css";

export type Connection = {
  method: Method;
  status: "waiting" | "connected" | "attention";
  active: boolean;
  every: string;
  import_paid: boolean;
  accounts: { id: string; name: string; on: boolean }[];
  sync_requested_at: string | null;
  last_sync_at: string | null;
  last_error: string | null;
  /** When they must sign in at the broker again. */
  sign_in_by?: string | null;
};

type Props = {
  connections: Connection[];
  /** How many stocks came from each connection. */
  stocks: Record<Method, number>;
  /** Whether each way can be offered: "ready", or a note to show instead. SnapTrade is left out when it is neither ready nor in use. */
  offer: Record<Method, "ready" | string>;
  /** First and last day of the uploaded trades. */
  span?: { from: string; to: string };
  /** Uploaded stocks whose average cost Robinhood knows better than we do. */
  averages: AverageCost[];
  averagesNote?: string;
  helperNote?: string;
  /** Set when the member has just come back from SnapTrade. */
  returned?: string;
};

const ABOUT: Record<Method, { title: string; text: string }> = {
  csv: {
    title: "By uploading a report",
    text: "Nothing to connect. Download your account activity from Robinhood and choose the file here. We work out what you own and what you paid, and show each buy and sell on the chart. Only your stock trades, and share counts from dividends to check them, are sent to Stockfolio. Upload a new report after you trade.",
  },
  helper: {
    title: "With a helper on your computer",
    text: "No company in between. A small program on your own computer signs in to Robinhood and sends us only your stocks, share counts and prices paid. It never sends your sign-in or account numbers. It updates while it is running on your computer.",
  },
  snaptrade: {
    title: "Through SnapTrade",
    text: "The easy way, and it works on a phone. You sign in on Robinhood's page and approve read-only access through SnapTrade, a service that links brokerage accounts. SnapTrade keeps a copy of your holdings.",
  },
  schwab: {
    title: "Straight from Schwab",
    text: "You sign in on Schwab's own page, which also works on a phone, and pick the accounts to share. No company in between. We save your stocks, share counts and prices paid, and never your password or full account numbers. Schwab asks you to sign in again every 7 days.",
  },
};

export function SchwabConnection({ c, stocks, offer, returned }: { c?: Connection; stocks: number; offer: "ready" | string; returned?: string }) {
  return (
    <section id="schwab" data-part="Schwab">
      <h2>Schwab</h2>
      <p className="muted">What you own at Schwab is added to your Robinhood stocks. Stockfolio only reads your account and never places orders.</p>
      {c && c.status !== "waiting" && <p><Link href="/portfolio">See your portfolio</Link></p>}
      {returned === "stopped" && <p className="notice" role="status">You left before finishing, so nothing was changed.</p>}
      {returned === "failed" && <p className="notice error" role="alert">Schwab could not be connected. Try again. If it keeps failing, check that your app says Ready For Use on developer.schwab.com, and that this version&apos;s migration was run in Supabase.</p>}
      <Way method="schwab" c={c} both={false} connections={[]} averages={[]} stocks={{ snaptrade: 0, helper: 0, csv: 0, schwab: stocks }} offer={{ snaptrade: "", helper: "", csv: "", schwab: offer }} />
      <p className="muted">Only you, the admin, can see this for now. Your members can connect once Schwab has approved Stockfolio as a company.</p>
    </section>
  );
}

export function RobinhoodConnections(p: Props) {
  const linked = p.connections.filter((c) => c.status !== "waiting");
  // What can be used right now comes first.
  const usable = (m: Method) => p.offer[m] === "ready" || linked.some((c) => c.method === m);
  const order = (["snaptrade", "csv", "helper"] as const).filter((m) => m !== "snaptrade" || usable(m)).toSorted((a, b) => Number(usable(b)) - Number(usable(a)));
  return (
    <section id="robinhood" data-part="Robinhood">
      <h2>Robinhood</h2>
      <p className="muted">
        Connect your account to see everything you own on one page. Pick any way. Stockfolio cannot trade for
        you, and you can still type your holdings in on <Link href="/portfolio#all">Portfolio</Link> instead.
      </p>
      {linked.length > 0 && <p><Link href="/portfolio">See your portfolio</Link></p>}
      {p.returned === "stopped" && <p className="notice" role="status">You left before finishing, so nothing was connected.</p>}
      {p.returned === "failed" && <p className="notice error" role="alert">Robinhood could not be connected. Try again.</p>}
      {order.map((m) => (
        <Way key={m} method={m} c={p.connections.find((c) => c.method === m)} both={linked.length > 1} {...p} />
      ))}
    </section>
  );
}

function Way({ method, c, both, stocks, offer, span, averages, averagesNote, helperNote, returned }: Props & { method: Method; c?: Connection; both: boolean }) {
  const [busy, start] = useTransition();
  const [error, setError] = useState("");
  const [command, setCommand] = useState("");
  const [sure, setSure] = useState(false);
  const linked = c && c.status !== "waiting";
  const can = offer[method] === "ready";
  const waiting = method === "snaptrade" && returned === "back" && c?.status === "waiting";
  const polls = useRef(0);

  function run(fn: () => Promise<Result>, then?: (r: Result) => void) {
    setError("");
    start(async () => {
      const r = await fn();
      if (r.error) setError(r.error);
      else then?.(r);
    });
  }

  // Look again while something is on its way from SnapTrade (its first copy) or the helper.
  const expecting = waiting || (method === "helper" && ((!!command && !linked) || !!c?.sync_requested_at));
  useEffect(() => {
    if (!expecting) return;
    const t = setInterval(() => {
      if (++polls.current > 40) return clearInterval(t);
      start(async () => { await (method === "snaptrade" ? updateNow("snaptrade") : refreshAccount()); });
    }, 8000);
    return () => clearInterval(t);
  }, [expecting, method]);

  return (
    <div className={`card ${styles.way}`}>
      <h3>{ABOUT[method].title}</h3>
      {!linked && <p>{ABOUT[method].text}</p>}
      {method === "helper" && helperNote && can && <p className="muted">{helperNote}</p>}

      {linked ? (
        <>
          <p>
            <b>{c.status === "attention" ? "Needs your attention" : method === "csv" ? "Trades saved" : "Connected"}</b>
            {" · "}{stocks[method]} {stocks[method] === 1 ? "stock" : "stocks"}
            {c.last_sync_at && <> · updated <When at={c.last_sync_at} /></>}
          </p>
          {method === "csv" && span && (
            <p className="muted">Counts your trades from {longDay(span.from)} to {longDay(span.to)}. Shares you bought before that are not included.</p>
          )}
          {c.sign_in_by && c.status === "connected" && <p className="muted">Sign in again by <When at={c.sign_in_by} /> to keep it up to date.</p>}
          {both && (c.active
            ? <p className="muted">Stockfolio goes by this one.</p>
            : <p className="muted">Not used while another one is. <button type="button" disabled={busy} onClick={() => run(() => makeActive(method))}>Use this one instead</button></p>)}
          {c.last_error && <p className="notice error" role="alert">{c.last_error}</p>}
          {c.sync_requested_at && <p className="muted" role="status">Update asked for. It arrives within about two minutes if the helper is running.</p>}
          <Settings key={JSON.stringify([c.every, c.import_paid, c.accounts])} c={c} busy={busy} onSave={(f) => run(() => saveSettings(method, f))} />
        </>
      ) : waiting ? (
        <p className="notice" role="status">Robinhood is sending your holdings. This can take a few minutes, and you can leave this page.</p>
      ) : null}

      {method === "csv" && linked && averagesNote && <p className="muted">{averagesNote}</p>}
      {method === "csv" && linked && c.import_paid && averages.length > 0 && (
        <AverageCosts key={JSON.stringify(averages)} list={averages} accounts={c.accounts} />
      )}
      {method === "csv" && can && <TradesUpload key={c?.last_sync_at} again={!!linked} gaps={!!c?.last_error} />}
      <div className={styles.buttons}>
        {can && method === "snaptrade" && (!linked || c.status === "attention") && (
          <button type="button" className="primary" disabled={busy} onClick={() => run(connectSnaptrade, (r) => { window.location.href = r.url!; })}>
            {busy ? "One moment…" : linked ? "Sign in again" : "Connect Robinhood"}
          </button>
        )}
        {can && method === "schwab" && (
          <button type="button" className={linked && c.status === "connected" ? undefined : "primary"} disabled={busy} onClick={() => run(startSchwab, (r) => { window.location.href = r.url!; })}>
            {busy ? "One moment…" : linked ? "Sign in again" : "Connect Schwab"}
          </button>
        )}
        {can && method === "helper" && !command && (
          <button type="button" className={linked ? undefined : "primary"} disabled={busy} onClick={() => run(setUpHelper, (r) => setCommand(r.command!))}>
            {linked ? "Set up on another computer" : "Set up the helper"}
          </button>
        )}
        {linked && method !== "csv" && c.status === "connected" && <button type="button" disabled={busy} onClick={() => run(() => updateNow(method))}>Update now</button>}
        {(linked || (method === "helper" && command)) && (sure
          ? <>
              <button type="button" className="danger" disabled={busy} onClick={() => run(() => disconnect(method), () => { setSure(false); setCommand(""); })}>{method === "csv" ? "Yes, delete" : "Yes, disconnect"}</button>
              <button type="button" disabled={busy} onClick={() => setSure(false)}>Keep it</button>
            </>
          : <button type="button" className="danger" disabled={busy} onClick={() => setSure(true)}>{!linked ? "Cancel setup" : method === "csv" ? "Delete my trades" : "Disconnect"}</button>)}
      </div>
      {sure && linked && <p className="muted">{method === "csv" ? "This deletes your uploaded trades and the holdings worked out from them." : method === "schwab" ? "This deletes the holdings that came from Schwab and our saved sign-in. To end the access at Schwab too, remove Stockfolio from the connected apps in your Schwab settings." : "This deletes the holdings that came from it."} Anything you typed yourself stays.</p>}
      {!can && !linked && <p className="muted">{offer[method]}</p>}
      {error && <p className="notice error" role="alert">{error}</p>}
      {command && c?.status !== "connected" && <HelperSteps command={command} />}
      {command && linked && c.status === "connected" && <details><summary>Setup command</summary><HelperSteps command={command} /></details>}
    </div>
  );
}

function Settings({ c, busy, onSave }: { c: Connection; busy: boolean; onSave: (f: FormData) => void }) {
  const [dirty, setDirty] = useState(false);
  return (
    <form className={styles.settings} onChange={() => setDirty(true)} onSubmit={(e) => { e.preventDefault(); onSave(new FormData(e.currentTarget)); }}>
      {c.method === "csv" ? <input type="hidden" name="every" value="manual" /> : (
        <label>
          Update my holdings
          <select name="every" defaultValue={c.every}>
            {Object.entries(EVERY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
      )}
      <fieldset>
        <legend>Accounts to use</legend>
        {c.accounts.map((a) => (
          <label key={a.id} className={styles.check}><input type="checkbox" name="account" value={a.id} defaultChecked={a.on} />{a.name}</label>
        ))}
      </fieldset>
      <label className={styles.check}><input type="checkbox" name="import_paid" defaultChecked={c.import_paid} />Include the price I paid, to show my gain or loss</label>
      {dirty && <button type="submit" className="primary" disabled={busy}>{busy ? "Saving…" : "Save settings"}</button>}
    </form>
  );
}

function HelperSteps({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <ol className={styles.steps}>
      <li>Turn on agents in Robinhood. It asks you to open a separate agent account; you do not need to put money in it. <a href="https://robinhood.com/us/en/support/articles/onboarding-an-external-agent/" target="_blank" rel="noreferrer">Robinhood&apos;s guide</a></li>
      <li>Install <a href="https://nodejs.org/en/download" target="_blank" rel="noreferrer">Node.js</a> if you do not have it.</li>
      <li><a href="/stockfolio-helper.mjs" download>Download the helper</a> and open a terminal in the folder it is in.</li>
      <li>
        Run this command. The code in it works once, within 10 minutes.
        <code>{command}</code>
        <button type="button" onClick={() => navigator.clipboard.writeText(command).then(() => setCopied(true), () => {})}>{copied ? "Copied" : "Copy"}</button>
      </li>
      <li>Sign in to Robinhood in the window that opens, and leave the terminal open. This page updates by itself.</li>
    </ol>
  );
}

/** A time in the reader's own time zone, which the server does not know. */
function When({ at }: { at: string }) {
  return <time dateTime={at} suppressHydrationWarning>{new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time>;
}
