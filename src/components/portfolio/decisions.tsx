"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { DecisionsAnswer } from "@/app/api/portfolio/decisions/route";
import type { PlanStore } from "@/components/plans/plan-store";
import { asks, ENOUGH, EVEN, LOOK_BACK, tally, toReplay, verdict, type LookBack } from "@/lib/look-back";
import { allPatterns } from "@/lib/patterns";
import { ANSWERS, SURE, usd, type Answer } from "@/lib/plans";
import { Lacks } from "./basis";
import { KnownThen } from "./known";
import styles from "./decisions.module.css";

// "Your decisions": what they decided, whether their reason turned out to be true, and what the price did
// next to the S&P 500. They answer before they see the price, so that the price does not answer for them.

type Got = DecisionsAnswer | "failed" | null;
export const day = (d: string) => new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const chart = (s: string) => `/charts#${encodeURIComponent(s)}`;
const signed = (v: number) => `${Math.abs(v) < 0.0005 ? "" : v < 0 ? "−" : "+"}${Math.abs(v * 100).toFixed(1)}%`;

type Told = { held: string } | { again: string };

export function useDecisions() {
  const [got, setGot] = useState<Got>(null), [tries, setTries] = useState(0), [told, setTold] = useState<ReadonlySet<number>>(new Set());
  useEffect(() => {
    const stop = new AbortController();
    fetch("/api/portfolio/decisions", { signal: stop.signal }).then((r) => (r.ok ? r.json() : "failed")).then(setGot).catch(() => { if (!stop.signal.aborted) setGot("failed"); });
    return () => stop.abort();
  }, [tries]);
  const again = useCallback(() => { setGot(null); setTries((n) => n + 1); }, []);
  const said = useCallback((id: number, answer: Told) => {
    setTold((t) => new Set(t).add(id));
    setGot((g) => (g && g !== "failed" ? { ...g, list: g.list.map((x) => (x.id === id ? { ...x, ...answer } : x)) } : g));
  }, []);
  const list = got && got !== "failed" ? got.list : [];
  return { got, again, said, told, ready: list.filter(asks).length, count: list.length };
}

export function Decisions({ got, again, said, told, store }: Pick<ReturnType<typeof useDecisions>, "got" | "again" | "said" | "told"> & { store: PlanStore }) {
  if (got === null) return <p className="muted" role="status">Loading your decisions…</p>;
  if (got === "failed") return <p className="notice error" role="alert">Could not load your decisions. <button type="button" onClick={again}>Try again</button></p>;
  if (got.missing) return <p className="notice">This is not set up yet: run the decision reviews migration in Supabase.</p>;
  if (!got.list.length) return (
    <div className={styles.empty}>
      <h2>No decisions yet</h2>
      <p>Open a stock you have a plan for, press “Your record” and note what you decided, also when you decided not to act. Later we ask whether your reason was true.</p>
    </div>
  );
  // One they just answered stays where it is, with what happened under it.
  const ask = got.list.filter((x) => asks(x) || told.has(x.id)), left = ask.filter(asks).length, done = got.list.filter((x) => x.ready && !ask.includes(x)), early = got.list.filter((x) => !x.ready);
  return (
    <div className={styles.page}>
      {got.unread.length > 0 && <p className="notice" role="status">Prices could not be loaded for {got.unread.join(", ")}. <button type="button" onClick={again}>Try again</button></p>}
      {ask.length > 0 && (
        <section aria-labelledby="ask">
          <h2 id="ask">Look back {left > 0 && <small>{left}</small>}</h2>
          <p className={styles.under}>Answer first. Then we show what the price did.</p>
          <ul className={styles.asks}>{ask.map((x) => <Ask key={x.id} x={x} store={store} said={said} />)}</ul>
        </section>
      )}
      <Sums list={got.list} />
      {done.length > 0 && <section aria-labelledby="done"><h2 id="done">What came of it <small>{done.length}</small></h2><ul className={styles.rows}>{done.map((x) => <Row key={x.id} x={x} />)}</ul></section>}
      {early.length > 0 && <section aria-labelledby="early"><h2 id="early">Too early to tell <small>{early.length}</small></h2><ul className={styles.rows}>{early.map((x) => <Row key={x.id} x={x} />)}</ul></section>}
      <details className={styles.how}>
        <summary>How this is counted</summary>
        <p>We look back after {LOOK_BACK.day} days if your time frame was hours, {LOOK_BACK.short} days if it was weeks, 3 months if it was months and 6 months if it was longer.</p>
        <p>Both returns run from the close on the day you decided to the close on the day we look back, with dividends. The S&amp;P 500 is the fund SPY.</p>
        <p>If you wanted to own it, the price went your way when the stock did better than the S&amp;P 500. If you sold, passed or waited, it went your way when the stock did worse. Less than {EVEN * 100} percentage point apart is about the same.</p>
        <p>With each decision we save what our research showed at that moment. Decisions from before we did that have no such list. While we wait, we hide how the price has done since, so it can’t color your answer.</p>
        <p>If you noted more than one decision about a stock on one day, the last one counts. This is about your past, not a prediction.</p>
        <p>A pattern shows from {ENOUGH} decisions on. “Right on price” means it did better than the S&amp;P 500 when you chose to own the stock, and worse when you did not. Your reason counts only when you answered Yes or No, and the price only when it was not about the same.</p>
      </details>
    </div>
  );
}

const Said = ({ x }: { x: LookBack }) => <p className={styles.said}><Link href={chart(x.s)} prefetch={false}>{x.s}</Link> <b>{x.what}</b> <span>{day(x.at)}{x.price ? ` at ${usd(x.price)}` : ""}{x.sure ? ` · ${SURE[x.sure]}` : ""}</span></p>;

function Ask({ x, store, said }: { x: LookBack; store: PlanStore; said: (id: number, answer: Told) => void }) {
  const [busy, setBusy] = useState(false), [bad, setBad] = useState(false), replay = toReplay(x), open = asks(x);
  async function answer(a: Answer) {
    setBusy(true); setBad(false);
    const text = ANSWERS[a], saved = await store.note(x.s, replay ? "again" : "review", text, { price: null, owned: null, hold_for: null }, { about: x.id });
    setBusy(false);
    if (saved) said(x.id, replay ? { again: text } : { held: text });
    else setBad(true);
  }
  return (
    <li className={x.known ? styles.replay : undefined}>
      <div>
        <Said x={x} />
        {x.reason && <blockquote>{x.reason}</blockquote>}
        <Lacks x={x} />
      </div>
      {x.known && <div className={styles.facts}><h3>What was known on {day(x.at)}</h3><KnownThen known={x.known} at={x.at} /></div>}
      <div className={styles.ask}>
        {open ? <>
          <p className={styles.q}>{replay ? "Knowing only this, the same again?" : "Did your reason turn out to be true?"}</p>
          <div className={styles.answers}>{(Object.keys(ANSWERS) as Answer[]).map((a) => <button key={a} type="button" disabled={busy} onClick={() => void answer(a)}>{ANSWERS[a]}</button>)}</div>
          {bad && <p role="alert">Not saved. Try again.</p>}
        </> : <div role="status" className={styles.told}><p className={styles.q}>{verdict(x)}</p><Moved s={x.s} moved={x.moved} />{x.moved && <p>From {day(x.at)} to {day(x.due)}.</p>}</div>}
      </div>
    </li>
  );
}

/** What the stock and the S&P 500 did since. */
export function Moved({ s, moved }: { s: string; moved: LookBack["moved"] }) {
  if (!moved) return null;
  const top = Math.max(Math.abs(moved.you), Math.abs(moved.index), 0.02);
  const bar = (name: string, v: number, own?: boolean) => <p><span>{name}</span><span className={styles.track} aria-hidden="true"><i className={own ? styles.own : styles.index} style={{ width: `${(Math.abs(v) / top) * 50}%`, [v < 0 ? "right" : "left"]: "50%" }} /></span><b>{signed(v)}</b></p>;
  return <div className={styles.moved}>{bar(s, moved.you, true)}{bar("S&P 500", moved.index)}</div>;
}

const AGAIN: Record<string, string> = { [ANSWERS.yes]: "You would decide the same again.", [ANSWERS.no]: "You would not decide the same again.", [ANSWERS.unsure]: "Not sure you would decide the same again." };

function Row({ x }: { x: LookBack }) {
  return (
    <li>
      <div>
        <Said x={x} />
        {x.reason && <p className={styles.reason}>“{x.reason}”</p>}
        <p className={styles.verdict}>{x.ready ? verdict(x) : `We look back on ${day(x.due)}`}</p>
        <Lacks x={x} />
        {x.again && <p className={styles.reason}>{AGAIN[x.again]}</p>}
        {x.known && <details className={styles.then}><summary>What was known that day</summary><KnownThen known={x.known} at={x.at} /></details>}
      </div>
      {(x.ready || !x.known) && <Moved s={x.s} moved={x.moved} />}
    </li>
  );
}

/** Being right and being lucky are different things, so the count is a square. */
function Sums({ list }: { list: LookBack[] }) {
  const seen = allPatterns(list), t = tally(list), rated = t.sure.filter((k) => k.of);
  if (!t.finished && !rated.length && !seen.length) return null;
  const cell = (n: number, text: string, good?: boolean) => <td className={good ? styles.good : undefined}><b>{n}</b><span>{text}</span></td>;
  return (
    <section className={styles.sums} aria-label="In numbers">
      <div>
        <h2>Right or lucky?</h2>
        <table className={styles.square}>
          <thead><tr><td /><th scope="col">Price went your way</th><th scope="col">It did not</th></tr></thead>
          <tbody>
            <tr><th scope="row">Reason held</th>{cell(t.skill, "Right for your reason", true)}{cell(t.unlucky, "Right reason, wrong price")}</tr>
            <tr><th scope="row">It did not</th>{cell(t.luck, "Lucky")}{cell(t.wrong, "Wrong on both")}</tr>
          </tbody>
        </table>
        <p className={styles.under}>Only decisions you recorded: {t.finished} so far{t.finished < ENOUGH && ", too few to say much"}.</p>
      </div>
      {rated.length > 0 && <div>
        <h2>How sure were you?</h2>
        <ul className={styles.sure}>
          {rated.map((k) => (
            <li key={k.k}><span>{SURE[k.k]}</span><span className={styles.dots} aria-hidden="true"><i style={{ width: `${(k.held / k.of) * 100}%` }} /></span><b>{k.held} of {k.of} held{k.of < ENOUGH ? ", too few to say" : ""}</b></li>
          ))}
        </ul>
        <p className={styles.under}>How often your reason held, by how sure you said you were.</p>
      </div>}
      {seen.length > 0 && <div><h2>Your patterns</h2><ul className={styles.seen}>{seen.map((s) => <li key={s}>{s}</li>)}</ul></div>}
    </section>
  );
}
