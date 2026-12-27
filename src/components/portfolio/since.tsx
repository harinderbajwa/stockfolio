"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { SHOWN, went, type Briefing, type Stock } from "@/lib/since";
import { ChangeOffer } from "@/components/weekly-email";
import { chart, count } from "./portfolio";
import styles from "./since.module.css";

// "What changed" on the Portfolio page: only what is unusual since the member's last visit, each with its number
// and its source, and what we checked that did not change. Never what to do about it.

type Got = { briefing: Briefing | null } | "failed" | null;
type Span = "visit" | "7" | "30";
export type News = { got: Got; span: Span; pick: (s: Span) => void; again: () => void };

export function useBriefing(on: boolean, /** whether they own anything: with their first stock there is something to ask for */ owns: boolean): News {
  const [got, setGot] = useState<Got>(null), [span, setSpan] = useState<Span>("visit"), [tries, setTries] = useState(0), [had, setHad] = useState(owns);
  if (had !== owns) { setHad(owns); setGot(null); }
  useEffect(() => {
    if (!on) return;
    const stop = new AbortController();
    fetch(`/api/portfolio/since${span === "visit" ? "" : `?days=${span}`}`, { method: "POST", signal: stop.signal }).then((r) => (r.ok ? r.json() : "failed")).then(setGot).catch(() => { if (!stop.signal.aborted) setGot("failed"); });
    return () => stop.abort();
  }, [on, owns, span, tries]);
  return { got, span, pick: (s) => { if (s !== span) { setGot(null); setSpan(s); } }, again: () => { setGot(null); setTries((n) => n + 1); } };
}

const total = (b: Briefing) => b.changed.length + b.along.length + b.same.length;
export const sinceWords = (got: Got) => got === null ? "Checking…" : got === "failed" || !got.briefing ? "Could not check" : got.briefing.changed.length ? count(got.briefing.changed.length) : "Nothing important";

const day = (d: string) => new Date(d.length === 10 ? `${d}T12:00:00Z` : d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", ...(d.length === 10 && { timeZone: "UTC" }) });
const away = (url: string, words: string) => <a href={url} target="_blank" rel="noopener noreferrer">{words}</a>;

export function SinceTab({ got, span, pick, again }: News) {
  const b = got !== null && got !== "failed" ? got.briefing : null;
  return (
    <div className={styles.since}>
      <div className={styles.top}>
        <h2>{!b ? "What changed" : `${b.visit ? `Since ${day(b.since)}` : `The last ${span === "visit" ? 7 : span} days`}: ${b.changed.length ? `${b.changed.length} of ${count(total(b))} changed` : "nothing important changed"}`}</h2>
        <div className={styles.span} role="group" aria-label="How far back">{([["visit", "Last visit"], ["7", "7 days"], ["30", "30 days"]] as const).map(([id, name]) => <button key={id} type="button" aria-pressed={span === id} onClick={() => pick(id)}>{name}</button>)}</div>
      </div>
      {got === null && <p role="status">Checking your stocks…</p>}
      {(got === "failed" || (got && !b)) && <p className="notice error" role="alert">Could not check your stocks. <button type="button" onClick={again}>Try again</button></p>}
      {b && <Told b={b} again={again} first={span === "visit" && !b.visit} />}
      {b && <ChangeOffer />}
    </div>
  );
}

function Told({ b, again, first }: { b: Briefing; again: () => void; first: boolean }) {
  const rest = b.changed.slice(SHOWN), quiet = b.same.length;
  return (
    <>
      <p className={styles.under}>{b.market === null ? "No trading day has closed since then." : `S&P 500: ${went(b.market)}${b.wild ? ", an unusually big move" : ""}.`}{b.missing ? " To remember your visits, run the member visits migration in Supabase." : first ? " From your next visit on, you see what changed since this one." : ""}</p>
      {b.changed.length > 0 && <ul className={styles.list}>{b.changed.slice(0, SHOWN).map((x) => <One key={x.s} x={x} />)}</ul>}
      {rest.length > 0 && <details className={styles.more}>
        <summary>{rest.length} more: {rest.map((x) => `${x.s}${x.move === null ? "" : ` ${went(x.move)}`}`).join(", ")}</summary>
        <ul className={styles.list}>{rest.map((x) => <One key={x.s} x={x} />)}</ul>
      </details>}
      {b.along.length > 0 && <p className={styles.coming}><b>Moved with the whole market:</b> {b.along.map((x) => `${x.s} ${went(x.move!)}`).join(", ")}</p>}
      {quiet > 0 && <p className={styles.quiet}><b>Nothing important changed in {b.changed.length || b.along.length ? `the other ${quiet === 1 ? "one" : quiet}` : quiet === 1 ? "your stock" : `your ${quiet} stocks`}.</b></p>}
      {b.noFilings.length > 0 && <p className={styles.under}>Without SEC filings: {b.noFilings.join(", ")}. We do not have those.</p>}
      {b.gaps.map((g) => <p key={g.what} className="notice">Could not check {g.what} of {g.stocks.join(", ")}.{g.retry && <> <button type="button" onClick={again}>Try again</button></>}</p>)}
      {b.coming.length > 0 && <p className={styles.coming}><b>Reports in the next 7 days:</b> {b.coming.map((c) => `${c.s} ${day(c.day)}`).join(", ")}</p>}
      <details className={styles.more}>
        <summary>Everything we checked</summary>
        <ul className={styles.all}>{[...b.changed, ...b.along, ...b.same].map((x) => <li key={x.s}><b>{x.s}</b><span>{x.move === null ? "No new price" : went(x.move)}</span><span>{x.routine.length ? x.routine.map((f, i) => <span key={f.url}>{i > 0 && ", "}{away(f.url, f.words)}</span>) : "–"}</span></li>)}</ul>
        {b.skipped > 0 && <p>{count(b.skipped)} were not checked. We check 60 at most, those with a plan first.</p>}
      </details>
      <details className={styles.more}>
        <summary>What counts as important</summary>
        <p>Something you asked us to watch. An earnings report. An SEC filing about a large event, such as a new top manager or a big agreement. A price move of 2% or more that beats 95% of its equally long moves in the past year. When the S&amp;P 500 itself moved that much, a stock must also have moved apart from it.</p>
        <p>Left out: ordinary price moves, headlines, and routine filings such as shareholder votes. Your own plans come first, then stocks you wrote a reason for.</p>
      </details>
    </>
  );
}

function One({ x }: { x: Stock }) {
  return (
    <li>
      <p className={styles.name}><Link href={chart(x.s)} prefetch={false}>{x.s}</Link>{!x.owned && <small>Not owned</small>}</p>
      <div>
        {x.changes.map((c, i) => <p key={i}><b>{c.text}</b> {c.source && <span className={styles.source}>{away(c.source.url, c.source.name)}</span>}{c.more && <small>{c.more}</small>}</p>)}
        {x.why && <p className={styles.why}><span>Your reason:</span> {x.why}</p>}
      </div>
    </li>
  );
}
