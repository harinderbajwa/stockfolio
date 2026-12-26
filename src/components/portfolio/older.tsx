"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ANSWERS, usd, type Answer } from "@/lib/plans";
import type { OldTrade, ReplayDay, ReplayList } from "@/lib/replay";
import { day, Moved } from "./decisions";
import { Part, Tag, Unknown } from "./basis";
import { KnownThen } from "./known";
import styles from "./decisions.module.css";

// Decision Replay for the trades in their uploaded report, one at a time: what was known that day, their
// answer, and only then what came of it. The server does not send the outcome before they answer.

const url = (t: OldTrade) => `/api/portfolio/replay?trade=${encodeURIComponent(idOf(t))}`;
const idOf = (t: OldTrade) => `${t.s} ${t.day} ${t.kind}`;
const DID = { buy: "You bought", sell: "You sold" };

export function OlderTrades() {
  const [got, setGot] = useState<ReplayList | "failed" | null>(null), [tries, setTries] = useState(0), [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set()), [pick, setPick] = useState("");
  useEffect(() => {
    const stop = new AbortController();
    fetch("/api/portfolio/replay", { signal: stop.signal }).then((r) => (r.ok ? r.json() : "failed")).then(setGot).catch(() => { if (!stop.signal.aborted) setGot("failed"); });
    return () => stop.abort();
  }, [tries]);
  if (got === null) return null;
  if (got === "failed") return <p className="notice error" role="alert">Could not load your older trades. <button type="button" onClick={() => { setGot(null); setTries((n) => n + 1); }}>Try again</button></p>;
  if (got.missing) return <p className="notice">Replaying older trades is not set up yet: run the trade replays migration in Supabase.</p>;
  if (!got.trades.length) return null;

  const left = got.trades.filter((t) => !t.again), done = got.trades.filter((t) => t.again), next = left.filter((t) => !skipped.has(idOf(t)));
  // One they are on stays until they go on, also once it is answered.
  const now = got.trades.find((t) => idOf(t) === pick) ?? next[0] ?? left[0];
  const go = (from: OldTrade) => { setSkipped((s) => new Set(s).add(idOf(from))); setPick(""); };
  const answered = (t: OldTrade, again: string) => { setPick(idOf(t)); setGot({ trades: got.trades.map((x) => (idOf(x) === idOf(t) ? { ...x, again } : x)) }); };
  return (
    <Part kind="rebuilt"><div className={styles.page}>
      <section aria-labelledby="older">
        <h2 id="older">Replay an older trade <small>{left.length ? `${left.length} left` : "All replayed"}</small></h2>
        <p className={styles.under}>What was known that day first. Then what came of it.</p>
        {now && <ul className={styles.asks}><One key={idOf(now)} t={now} last={next.filter((t) => t !== now).length === 0} go={() => go(now)} answered={(a) => answered(now, a)} /></ul>}
        {done.length > 0 && <details className={styles.how}>
          <summary>Replayed <small>{done.length}</small></summary>
          <ul className={styles.past}>{done.map((t) => <li key={idOf(t)}><button type="button" className="link" onClick={() => { setPick(idOf(t)); document.getElementById("older")?.scrollIntoView({ block: "start" }); }}>{DID[t.kind]} {t.s}, {day(t.day)}</button> <span>Same again? {t.again}</span></li>)}</ul>
        </details>}
      </section>
    </div></Part>
  );
}

function One({ t, last, go, answered }: { t: OldTrade & { again: string | null }; last: boolean; go: () => void; answered: (again: string) => void }) {
  const [x, setX] = useState<ReplayDay | "failed" | null>(null), [tries, setTries] = useState(0), [busy, setBusy] = useState(false), [bad, setBad] = useState(false);
  const from = url(t);
  useEffect(() => {
    const stop = new AbortController();
    fetch(from, { signal: stop.signal }).then((r) => (r.ok ? r.json() : "failed")).then(setX).catch(() => { if (!stop.signal.aborted) setX("failed"); });
    return () => stop.abort();
  }, [from, tries]);
  async function answer(a: Answer) {
    setBusy(true); setBad(false);
    const r = await fetch("/api/portfolio/replay", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ trade: idOf(t), again: ANSWERS[a] }) }).then((q) => (q.ok ? (q.json() as Promise<ReplayDay>) : null)).catch(() => null);
    setBusy(false);
    if (r) { setX(r); answered(r.again!); } else setBad(true);
  }
  const ready = x && x !== "failed" ? x : null, moved = ready?.moved;
  return (
    <li className={styles.replay}>
      <div>
        <p className={styles.said}><b>{DID[t.kind]}</b> <Link href={`/charts#${encodeURIComponent(t.s)}`} prefetch={false}>{t.s}</Link> <span>{day(t.day)}{t.price ? ` at ${usd(t.price)}` : ""}</span> <Tag kind="rebuilt" /></p>
        {ready && <Unknown hold={ready.hold} />}
      </div>
      <div className={styles.facts}>
        <h3>What was known before {day(t.day)}</h3>
        {x === null ? <p role="status">Looking it up…</p> : x === "failed" ? <p role="alert">Could not load it. <button type="button" className="link" onClick={() => { setX(null); setTries((n) => n + 1); }}>Try again</button></p>
          : x.known ? <KnownThen known={x.known} at={t.day} /> : <p>We can’t put this day back: we have no matching prices for {t.s}.</p>}
      </div>
      <div className={styles.ask}>
        {ready?.again ? <div role="status" className={styles.told}>
          <p className={styles.q}>{!moved ? "No price to compare" : moved.way === "even" ? "About the same as the S&P 500" : `${t.s} did ${moved.you > moved.index ? "better" : "worse"} than the S&P 500`}</p>
          <Moved s={t.s} moved={ready.moved} />
          {ready.moved && <p>From {day(t.day)} to {day(ready.due)}.</p>}
          <p>Same again? You said: {ready.again}.</p>
          <p>Judgment or luck? Without your reason, we can’t tell.</p>
        </div> : ready?.known && <>
          <p className={styles.q}>Knowing only this, the same again?</p>
          <div className={styles.answers}>{(Object.keys(ANSWERS) as Answer[]).map((a) => <button key={a} type="button" disabled={busy} onClick={() => void answer(a)}>{ANSWERS[a]}</button>)}</div>
          {bad && <p role="alert">Not saved. Try again.</p>}
        </>}
        {!last && x !== null && <button type="button" className={styles.go} onClick={go}>{ready?.again ? "Next trade" : "Another trade"}</button>}
      </div>
    </li>
  );
}
