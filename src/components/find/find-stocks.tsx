"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { NotAdvice } from "@/components/not-advice";
import { catchesOf, EVERY, namesOf, pick, priceOf, QUESTIONS, WANTS, type Stock } from "@/lib/chart-rules/find";
import type { FoundScore } from "@/lib/find";
import styles from "./find.module.css";
import { Ways } from "./ways";

/** Rows shown before "Show all". */
const FEW = 25;
/** Fewer weeks than this say too little. */
const ENOUGH = 8;
const pct = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v * 100).toFixed(Math.abs(v) < 0.0995 ? 1 : 0)}%`;
const day = (d: number) => new Date(d).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
/** About when three months of trading days are over. */
const over = (first: string) => Date.parse(first) + 92 * 86_400_000;

/** A small picture for each want. */
const ART: Record<string, React.ReactNode> = {
  calm: <path d="M2 24c10-7 16-7 26 0s16 7 26 0" />,
  growing: <path d="M5 42V31M18 42V24M31 42V15M44 42V5" strokeWidth="8" />,
  price: <><path d="M5 7h20l27 21-16 17L5 24z" /><circle cx="15" cy="15" r="3" /></>,
  strong: <path d="M28 4l20 7v13c0 11-8 18-20 22C16 42 8 35 8 24V11zM18 24l7 7 13-14" />,
};

/**
 * "Find stocks": no stock has everything, so they pick what they want most, and then which catches they can't live with. The same for
 * everyone, in the order of the alphabet.
 */
export function FindStocks({ stocks, rides, saved }: { stocks: Stock[]; rides: boolean; saved: { weeks: number; first: string | null } | null }) {
  // The choice is in the address, so that the way back from a stock keeps the list: what they want most, and all they ask for.
  const query = useSearchParams(), asked = Number(query.get("ask")), top = WANTS.find((q) => q.id === query.get("want")) ?? null;
  const want = top ? top.bit | (Number.isInteger(asked) && asked > 0 && asked <= EVERY ? asked : 0) : 0;
  const [all, setAll] = useState(false);
  const { list, unknown } = pick(stocks, want), perfect = pick(stocks, EVERY).list.length;

  function go(id: string | null, ask: number) {
    setAll(false);
    history.replaceState(null, "", id ? `?want=${id}&ask=${ask}` : location.pathname);
  }

  return (
    <main className={`wrap ${styles.page}`}>
      <Ways open="stocks" />
      <h1>Every stock has a catch</h1>
      <p className={styles.intro}>
        {rides && <>Of {stocks.length} large US stocks, <b>{perfect || "none"}</b> {perfect === 1 ? "is" : "are"} calm, strong, growing, profitable, low in price and rich in cash. </>}So what do you want most?
      </p>

      <div className={styles.asks} role="group" aria-label="What you want most" data-guide="ask">
        {WANTS.map((q) => {
          const off = q.id === "calm" && !rides, cost = off ? null : priceOf(stocks, q.bit);
          return (
            <button key={q.id} type="button" aria-pressed={top === q} disabled={off} onClick={() => (top === q ? go(null, 0) : go(q.id, q.bit))}>
              <svg viewBox="0 0 56 48" aria-hidden="true">{ART[q.id]}</svg>
              <b>{q.name}</b><span>{off ? "Not loaded just now" : q.text}</span>
              {cost && <em><strong>The catch</strong> Only {cost.here} in 100 {cost.q.few}, against {cost.all} of all stocks.</em>}
            </button>
          );
        })}
      </div>

      <section className={styles.found} data-guide="found" aria-label="The list">
        {top && (
          <>
            <div className={styles.without} role="group" aria-label="What you can’t live with">
              <h2>What can’t you live with?</h2>
              {QUESTIONS.filter((q) => q !== top && (rides || q.id !== "calm")).map((q) => {
                const on = !!(want & q.bit), fewer = list.length - pick(stocks, want | q.bit).list.length;
                return <button key={q.id} type="button" aria-pressed={on} disabled={!on && !fewer} onClick={() => go(top.id, want ^ q.bit)}>{q.catch}{on ? <i>out</i> : <i>−{fewer}</i>}</button>;
              })}
            </div>
            <p className={styles.count} aria-live="polite"><b>{list.length}</b> of {stocks.length} stocks{list.length > 0 && ", each with its catch"}</p>
            {list.length === 0 && <p>Nothing is left. Tap one catch again to live with it.</p>}
            {list.length > 0 && (
              <ul className={styles.list}>
                {(all ? list : list.slice(0, FEW)).map((x) => (
                  <li key={x.s}>
                    <Link href={`/charts#${encodeURIComponent(x.s)}`} prefetch={false}>
                      <span className={styles.who}><b>{x.name}</b><small>{x.s}{x.about && ` · ${x.about}`}</small></span>
                      <span className={styles.but}>{said(x)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {!all && list.length > FEW && <button type="button" className={styles.more} onClick={() => setAll(true)}>Show all {list.length}</button>}
            <p className={styles.small}>From A to Z, not best to worst.{unknown > 0 && ` ${unknown} more could belong here, but we can’t tell.`}</p>
          </>
        )}
      </section>

      {top && (
        <section className={styles.meant}>
          <h2>What it has meant</h2>
          <ul>
            {QUESTIONS.filter((q) => want & q.bit).map((q) => <li key={q.id}><b>{q.name}</b><span>{q.meant ?? "We have not tested this one."}</span></li>)}
          </ul>
          <p>None of this has been shown to make a price go up. A list is a place to start reading.</p>
          {saved && <Later key={want} want={want} saved={saved} />}
        </section>
      )}
      <NotAdvice />
    </main>
  );
}

/** "Very bumpy ride, more debt than cash". */
function said(x: Stock) {
  const words = catchesOf(x).map((q) => (q.id === "calm" && x.ride === 3 ? "Very bumpy ride" : q.id === "strong" && x.letter ? `Letter ${x.letter}` : q.catch));
  const more = x.known === EVERY ? "" : words.length ? " (as far as we can tell)" : "None that we can tell";
  return words.map((w, i) => (i && !w.startsWith("Letter") ? w[0].toLowerCase() + w.slice(1) : i ? `l${w.slice(1)}` : w)).join(", ") + more || "None of these";
}

/** How the earlier lists with these answers did, once three months are over. */
function Later({ want, saved }: { want: number; saved: { weeks: number; first: string | null } }) {
  const [now] = useState(() => Date.now()), due = saved.first ? over(saved.first) : null, ready = due !== null && now > due;
  const [score, setScore] = useState<FoundScore | null | "busy">("busy");
  useEffect(() => {
    if (!ready) return;
    let gone = false;
    fetch(`/api/find?want=${want}`).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((s) => { if (!gone) setScore(s); });
    return () => { gone = true; };
  }, [want, ready]);

  if (!ready) return <p className={styles.small}>We save this list every week, and publish how it did three months later, misses included.{due && ` The first results come around ${day(due)}.`}</p>;
  if (score === "busy") return <p className={styles.small}>Looking up how earlier lists did…</p>;
  if (!score) return <p className={styles.small}>How earlier lists did could not be loaded just now.</p>;
  if (!score.weeks || score.list === null || score.everyone === null) return <p className={styles.small}>Too few stocks had all of it to keep a score.</p>;
  return (
    <div className={styles.later}>
      <h3>How our earlier lists did in three months</h3>
      <dl>
        <div><dt>{namesOf(want)}</dt><dd>{pct(score.list - 1)}</dd></div>
        <div><dt>All large US stocks</dt><dd>{pct(score.everyone - 1)}</dd></div>
      </dl>
      <p className={styles.small}>The usual stock, in {score.weeks === 1 ? "1 week" : `${score.weeks} weeks`} of saved lists. The list did better in {score.better} of them.{score.weeks < ENOUGH && " Too early to judge."} It does not tell what comes next.</p>
    </div>
  );
}
