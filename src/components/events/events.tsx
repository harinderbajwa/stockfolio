"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { HoldPicker, useHoldPlan } from "@/components/hold-picker";
import { NotAdvice } from "@/components/not-advice";
import { EFFECT_TEST } from "@/lib/chart-rules/effects";
import { addDays, AHEAD, asSpan, BACK, type Calendar, type Effect, type Sig, type Span } from "@/lib/events";
import type { RoleId } from "@/lib/hold";
import type { Report } from "@/lib/yahoo";
import styles from "./events.module.css";

// What happens between two days: events that move the whole market, and the earnings reports of
// the stocks the member owns, each with what it did or could do to the signal. A report that is
// still to come never gets an "up" or "down": our tests found no way to tell. Dates come from
// /api/events, effects from /api/events/effect.

const PRESETS: { name: string; from: number; to: number }[] = [
  { name: "Last 30 days", from: -30, to: -1 },
  { name: "Next 7 days", from: 0, to: 7 },
  { name: "Next 30 days", from: 0, to: 30 },
  { name: "Next 3 months", from: 0, to: 92 },
];
const BATCH = 4, AT_ONCE = 3;

const usd = (v: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: v < 20 ? 2 : 0 }).format(v);
const pct = (v: number) => `${(Math.abs(v) * 100).toFixed(1)}%`;
const count = (n: number) => `${n} of your stocks`;
const dayName = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", o);
const id = (r: { s: string; day: string }) => `${r.s}:${r.day}`;

/** Loads one address; undefined while loading, null when it failed. */
function useLoad<T>(url: string): { got: T | null | undefined; retry: () => void } {
  const [state, setState] = useState<{ key: string; got: T | null }>();
  const [tries, setTries] = useState(0);
  const key = `${tries}${url}`;
  useEffect(() => {
    const stop = new AbortController();
    fetch(url, { signal: stop.signal }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((got) => { if (!stop.signal.aborted) setState({ key, got }); });
    return () => stop.abort();
  }, [key, url]);
  return { got: state?.key === key ? state.got : undefined, retry: () => setTries((n) => n + 1) };
}

type Effects = Record<string, Effect | "failed">;
/** Works out the effects a few reports at a time, and shows them as they arrive. */
function useEffects(reports: string, role: RoleId): Effects {
  const [state, setState] = useState<{ key: string; got: Effects }>({ key: "", got: {} });
  const key = `${role}:${reports}`;
  useEffect(() => {
    const list = reports ? reports.split(",") : [], stop = new AbortController();
    let next = 0;
    async function worker() {
      while (next < list.length && !stop.signal.aborted) {
        const part = list.slice(next, (next += BATCH));
        const found: Effect[] = await fetch(`/api/events/effect?role=${role}&e=${part.map(encodeURIComponent).join(",")}`, { signal: stop.signal }).then((r) => (r.ok ? r.json() : [])).catch(() => []);
        if (stop.signal.aborted) return;
        const add: Effects = Object.fromEntries(part.map((k) => [k, found.find((x) => id(x) === k) ?? "failed"]));
        setState((s) => ({ key, got: { ...(s.key === key ? s.got : {}), ...add } }));
      }
    }
    for (let i = 0; i < AT_ONCE; i++) worker();
    return () => stop.abort();
  }, [key, reports, role]);
  return state.key === key ? state.got : {};
}

type Props = { user: string; holdFor: RoleId | null; today: string; first: Span; /** members write their own plans, so this compares directions instead of signals */ plain: boolean };

export function Events({ user, holdFor, today, first, plain }: Props) {
  const plan = useHoldPlan(user, holdFor);
  const [span, setSpan] = useState(first);
  const { got: cal, retry } = useLoad<Calendar>(`/api/events?from=${span.from}&to=${span.to}`);
  const effects = useEffects(useMemo(() => (cal?.mine ?? []).map(id).join(), [cal]), plan.role);

  function pick(next: Span) {
    setSpan(next);
    history.replaceState(null, "", `/events?from=${next.from}&to=${next.to}`);
  }

  const days = [...new Set([...(cal?.market ?? []), ...(cal?.mine ?? [])].map((x) => x.day))].sort();
  return (
    <main className={`wrap ${styles.page}`}>
      <div className={styles.top}>
        <h1>Events</h1>
        <HoldPicker plan={plan} />
      </div>
      <Dates key={span.from + span.to} span={span} today={today} pick={pick} />

      {cal === undefined ? <p className={styles.lead} role="status">Looking up events…</p>
        : !cal ? <p className="notice error" role="alert">Could not load events. <button type="button" onClick={retry}>Try again</button></p>
        : (
          <>
            <Lead cal={cal} effects={effects} role={plan.role} plain={plain} />
            {(!cal.market || !cal.mine) && <p className="notice">{!cal.market && !cal.mine ? "The event dates" : cal.market ? "Your stocks' report dates" : "US economic reports"} could not be loaded. <button type="button" onClick={retry}>Try again</button></p>}
            <ol className={styles.days}>
              {days.map((d) => (
                <li key={d} className={styles.day}>
                  <h2><small>{d === today ? "Today" : d === addDays(today, 1) ? "Tomorrow" : dayName(d, { weekday: "long" })}</small>{dayName(d, { month: "short", day: "numeric" })}</h2>
                  <div>
                    {cal.market?.filter((x) => x.day === d).map((x) => (
                      <section key="market" className={styles.event}>
                        <h3>US economic reports <span className={styles.tag}>Whole market</span></h3>
                        <p>{x.names.join(", ")}</p>
                      </section>
                    ))}
                    {cal.mine?.some((x) => x.day === d) && (
                      <section className={styles.event}>
                        <h3>Earnings reports <span className={styles.tag}>Your stocks</span></h3>
                        <ul className={styles.stocks}>
                          {cal.mine.filter((x) => x.day === d).map((r) => <Stock key={r.s} r={r} e={effects[id(r)]} plain={plain} />)}
                        </ul>
                      </section>
                    )}
                  </div>
                </li>
              ))}
            </ol>
            <NotAdvice />
            <Notes plain={plain} />
          </>
        )}
    </main>
  );
}

function Dates({ span, today, pick }: { span: Span; today: string; pick: (s: Span) => void }) {
  const [from, setFrom] = useState(span.from), [to, setTo] = useState(span.to);
  const next = asSpan(from, to, today), changed = from !== span.from || to !== span.to;
  const min = addDays(today, -BACK), max = addDays(today, AHEAD);
  return (
    <form className={styles.dates} onSubmit={(e) => { e.preventDefault(); if (next) pick(next); }}>
      <div className={styles.presets} role="group" aria-label="Dates to show">
        {PRESETS.map((p) => {
          const s = { from: addDays(today, p.from), to: addDays(today, p.to) };
          return <button key={p.name} type="button" aria-pressed={s.from === span.from && s.to === span.to} onClick={() => pick(s)}>{p.name}</button>;
        })}
      </div>
      <label>From <input type="date" required min={min} max={max} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
      <label>to <input type="date" required min={min} max={max} value={to} onChange={(e) => setTo(e.target.value)} /></label>
      {changed && <button className="primary" disabled={!next}>Show</button>}
      {changed && from > to && <span role="status">The first day is after the last.</span>}
    </form>
  );
}

/** The short answer on top: how many of their stocks report, and what that means for signals. */
function Lead({ cal, effects, role, plain }: { cal: Calendar; effects: Effects; role: RoleId; plain: boolean }) {
  if (!cal.mine) return null;
  if (!cal.owned) return <p className={styles.lead}>Add the stocks you own to see their earnings reports here. <Link href="/account#robinhood">Bring in from Robinhood</Link> or <Link href="/charts">type them in on Charts</Link>.</p>;
  const n = new Set(cal.mine.map((r) => r.s)).size;
  if (!n) return <p className={styles.lead}>None of your stocks has an earnings report set in these days.</p>;
  const known = Object.values(effects).filter((e) => e !== "failed"), of = (f: (e: Effect) => boolean | undefined) => new Set(known.filter(f).map((e) => e.s)).size;
  const worse = of((e) => e.done?.shift === -1), better = of((e) => e.done?.shift === 1), risk = of((e) => e.ahead?.fall?.shift === -1), hope = of((e) => e.ahead?.rise?.shift === 1);
  return (
    <div className={styles.lead}>
      <p>{count(n)} {n === 1 ? "has" : "have"} an earnings report in these days.</p>
      {role === "day" && <p className={styles.fine}>You plan to sell within a day, so {plain ? "directions" : "signals"} are not compared here. Pick a longer time to see them.</p>}
      <ul>
        {worse > 0 && <li className={styles.down}><i aria-hidden="true">▼</i> <b>{worse}</b> {plain ? "turned down" : "got a worse signal"}</li>}
        {better > 0 && <li className={styles.up}><i aria-hidden="true">▲</i> <b>{better}</b> {plain ? "turned up" : "got a better signal"}</li>}
        {risk > 0 && <li className={styles.down}><i aria-hidden="true">▼</i> <b>{risk}</b> {plain ? "would turn down" : "would get a worse signal"} after a usual fall</li>}
        {hope > 0 && <li className={styles.up}><i aria-hidden="true">▲</i> <b>{hope}</b> {plain ? "would turn up" : "would get a better signal"} after a usual rise</li>}
      </ul>
    </div>
  );
}

const ICON = { "-1": "▼", 0: "●", 1: "▲" }, TONE = { "-1": styles.down, 0: styles.off, 1: styles.up };
type Shift = keyof typeof ICON;

/** "better", "worse" or "no real change", as a colored label. */
function Label({ shift, text }: { shift: number; text: string }) {
  const k = String(shift) as unknown as Shift;
  return <span className={`${styles.label} ${TONE[k]}`}><i aria-hidden="true">{ICON[k]}</i> {text}</span>;
}

/** One side of a coming report: what the signal becomes if the price goes that way. */
function Side({ name, now, then, plain }: { plain: boolean; name: string; now: Sig | null; then: (Sig & { shift: number }) | null }) {
  if (!then) return null;
  return (
    <li>
      <span>{name}</span>
      <span>{then.title === now?.title ? `${plain ? "Direction" : "Signal"} stays the same` : <>{plain ? "Direction" : "Signal"} becomes <b>{then.title}</b></>}</span>
      <Label shift={then.shift} text={then.shift < 0 ? plain ? "Turns down" : "Worse" : then.shift > 0 ? plain ? "Turns up" : "Better" : "No real change"} />
    </li>
  );
}

function Stock({ r, e, plain }: { plain: boolean; r: Report; e?: Effect | "failed" }) {
  const when = r.when === "before" ? "before the market opens" : r.when === "after" ? "after the market closes" : "";
  const gap = r.actual != null && r.expected != null ? r.actual - r.expected : null;
  const ok = e && e !== "failed" ? e : null, { done, ahead } = ok ?? {};
  return (
    <li>
      <Link href={`/charts#${encodeURIComponent(r.s)}`} prefetch={false}><b>{r.s}</b> <span>{r.name}</span></Link>
      <div className={styles.facts}>
        {gap != null && <p>Profit per share was ${r.actual!.toFixed(2)}, {Math.abs(gap) < 0.005 ? "as analysts expected" : `${gap > 0 ? "more" : "less"} than the $${r.expected!.toFixed(2)} analysts expected`}.</p>}
        {!e && <p className={styles.fine}>{plain ? "Checking its chart…" : "Checking the signal…"}</p>}
        {e === "failed" && <p className={styles.fine}>The effect on this stock could not be checked.</p>}
        {done && (
          <>
            <p>The price went <b className={done.move < 0 ? "neg" : "pos"}>{done.move < 0 ? "down" : "up"} {pct(done.move)}</b> around the report.</p>
            {ok!.now && done.after && done.shift != null && (
              <p className={styles.result}>
                <Label shift={done.shift} text={plain ? done.shift < 0 ? "Turned down" : done.shift > 0 ? "Turned up" : "About the same" : done.shift < 0 ? "Signal got worse" : done.shift > 0 ? "Signal got better" : "Signal about the same"} />
                <span>{ok!.now.title === done.after.title ? <><b>{done.after.title}</b> before and after</> : <><b>{ok!.now.title}</b> before, <b>{done.after.title}</b> after</>}</span>
              </p>
            )}
          </>
        )}
        {ok && !done && (
          <>
            <p>{when && `Comes ${when}. `}{r.actual != null && "The price has not fully reacted yet. "}{ok.now && <>{plain ? "Direction" : "Signal"} now: <b>{ok.now.title}</b>.</>}</p>
            {ahead ? (
              <>
                <p>It usually moves about <b>{pct(ahead.usual)}</b> on a report, up or down. That would be {usd(ahead.low)} or {usd(ahead.high)} from the last close.</p>
                {ahead.rise && ahead.fall && ahead.rise.title === ok.now?.title && ahead.fall.title === ok.now.title ? (
                  <p className={styles.result}><Label shift={0} text="No real change" /> <span>The {plain ? "direction" : "signal"} stays the same either way.</span></p>
                ) : <ul className={styles.sides}>
                  <Side plain={plain} name={`If it rises ${pct(ahead.usual)}`} now={ok.now} then={ahead.rise} />
                  <Side plain={plain} name={`If it falls ${pct(ahead.usual)}`} now={ok.now} then={ahead.fall} />
                </ul>}
              </>
            ) : <p className={styles.fine}>Not enough past reports to say how much it usually moves.</p>}
          </>
        )}
      </div>
    </li>
  );
}

function Notes({ plain }: { plain: boolean }) {
  const T = EFFECT_TEST;
  return (
    <div className={styles.notes}>
      <p>Reports about the economy can move the whole market, so no stocks are listed under them. Our source has them from about a month back to three weeks ahead, and it can miss some, mostly past ones. A company appears once it has set its report date.</p>
      <details>
        <summary>How we know</summary>
        <p>We cannot say whether a price will rise or fall on a report. In our tests, guessing the evening before was no better than a coin toss. So we show what each side would do to {plain ? "its direction" : "your signal"}, using the same rules as on Charts.</p>
        <p>We checked this on {T.reports.toLocaleString("en-US")} past reports of {T.stocks} large US stocks, {T.from} to {T.to}, for people who hold for months. Where a usual fall would {plain ? "turn the direction down, it really turned down" : "make the signal worse, it really got worse"} {T.worse.yes}% of the time. For the others it was {T.worse.no}%. Where a usual rise would {plain ? "turn it up, it turned up" : "make it better, it got better"} {T.better.yes}% of the time, against {T.better.no}%.</p>
        <p>A {plain ? "direction" : "signal"} can also change around a report for other reasons. It describes the chart and does not forecast the price.</p>
      </details>
    </div>
  );
}
