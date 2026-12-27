"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { NotAdvice } from "@/components/not-advice";
import { EVERY, namesOf, pick, QUESTIONS, type Stock } from "@/lib/chart-rules/find";
import { RIDES } from "@/lib/chart-rules/risk";
import type { FoundScore } from "@/lib/find";
import styles from "./find.module.css";

/** Rows shown before "Show all". */
const FEW = 25;
/** Fewer weeks than this say too little. */
const ENOUGH = 8;
const pct = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v * 100).toFixed(Math.abs(v) < 0.0995 ? 1 : 0)}%`;
const day = (d: number) => new Date(d).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
/** About when three months of trading days are over. */
const over = (first: string) => Date.parse(first) + 92 * 86_400_000;

/** "Find stocks": tap what matters, get every stock it is true for. The same for everyone, in the order of the alphabet. */
export function FindStocks({ stocks, rides, saved }: { stocks: Stock[]; rides: boolean; saved: { weeks: number; first: string | null } | null }) {
  // What was tapped is in the address, so that the way back from a stock keeps the list.
  const ask = Number(useSearchParams().get("ask")), want = Number.isInteger(ask) && ask > 0 && ask <= EVERY ? ask : 0;
  const [all, setAll] = useState(false);
  const { list, unknown } = pick(stocks, want), asked = QUESTIONS.filter((q) => want & q.bit);

  function tap(bit: number) {
    const next = want ^ bit;
    setAll(false);
    history.replaceState(null, "", next ? `?ask=${next}` : location.pathname);
  }

  return (
    <main className={`wrap ${styles.page}`}>
      <h1>Find stocks</h1>
      <p className={styles.intro}>Tap what matters to you.</p>

      <div className={styles.asks} role="group" aria-label="What matters to you" data-guide="ask">
        {QUESTIONS.map((q) => (
          <button key={q.id} type="button" aria-pressed={!!(want & q.bit)} disabled={q.id === "calm" && !rides} onClick={() => tap(q.bit)}>
            <b>{q.name}</b><span>{q.id === "calm" && !rides ? "Not loaded just now" : q.text}</span>
          </button>
        ))}
      </div>

      <section className={styles.found} data-guide="found" aria-label="The list">
        <p className={styles.count} aria-live="polite"><b>{list.length}</b> of {stocks.length} large US stocks{want ? "" : ". Tap above to narrow it down"}</p>
        {want > 0 && (
          <>
            {list.length === 0 && <p>None has all of it. Tap one off again.</p>}
            {list.length > 0 && (
              <ul className={styles.list}>
                {(all ? list : list.slice(0, FEW)).map((x) => (
                  <li key={x.s}>
                    <Link href={`/charts#${encodeURIComponent(x.s)}`} prefetch={false}>
                      <span className={styles.who}><b>{x.name}</b><small>{x.s}{x.about && ` · ${x.about}`}</small></span>
                      <span><small>Ride</small>{x.ride === null ? "–" : RIDES[x.ride].name}</span>
                      <span><small>Letter</small>{x.letter ?? "–"}</span>
                      <span><small>Sales</small>{x.growth === null ? "–" : pct(x.growth)}</span>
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

      {want > 0 && (
        <section className={styles.meant}>
          <h2>What it has meant</h2>
          <ul>
            {asked.map((q) => <li key={q.id}><b>{q.name}</b><span>{q.meant ?? "We have not tested this one."}</span></li>)}
          </ul>
          <p>None of this has been shown to make a price go up. A list is a place to start reading.</p>
          {saved && <Later key={want} want={want} saved={saved} />}
        </section>
      )}
      <NotAdvice />
    </main>
  );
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
