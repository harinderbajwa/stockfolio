"use client";

import Link from "next/link";
import { useState } from "react";
import { Ways } from "@/components/find/ways";
import { NotAdvice } from "@/components/not-advice";
import { alike, DIVIDEND_TEST as T, groupOf, SIGNS, usualYield, yieldOf, type Payer, type Peer } from "@/lib/chart-rules/dividend";
import { amountOf } from "@/lib/chart-rules/lose";
import { RIDES } from "@/lib/chart-rules/risk";
import styles from "./dividends.module.css";

const FEW = 25, PEERS = 10, LEAST = [0, 0.02, 0.03, 0.04];
const NAMES = ["No warning sign", "1 warning sign", "2 warning signs", "3 or more"];
const OFTEN: Record<number, string> = { 1: "once a year", 2: "twice a year", 4: "every three months", 12: "every month" };
export const usd = (v: number) => `$${v.toLocaleString("en-US", { maximumFractionDigits: v < 10 ? 2 : 0, minimumFractionDigits: v < 10 ? 2 : 0 })}`;
const each = (v: number) => `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 3 })}`;
export const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
/** "Very high for its price, was cut before" */
export const said = (x: Payer) => SIGNS.filter((q) => x.signs.includes(q.id)).map((q, i) => (i ? q.said[0].toLowerCase() + q.said.slice(1) : q.said)).join(", ");

/**
 * "Stocks that pay you": what an amount would have been paid at today's rate, beside how often such dividends were cut. The same for
 * everyone, in the order of the alphabet. The amount stays in the browser.
 */
export function FindDividends({ payers, of, failed }: { payers: Peer[]; of: number; failed: number }) {
  const [text, setText] = useState("10,000"), amount = amountOf(text), put = amount ?? 10_000;
  const [group, setGroup] = useState<number | null>(0), [least, setLeast] = useState(0), [raised, setRaised] = useState(false), [all, setAll] = useState(false), [find, setFind] = useState(""), word = find.trim().toLowerCase(), exact = payers.filter((x) => x.s.toLowerCase() === word);
  const groups = [0, 1, 2, 3].map((g) => payers.filter((x) => groupOf(x) === g)), others = payers.filter((x) => groupOf(x) === null);
  const inGroup = group === null ? others : groups[group], list = word ? exact.length ? exact : payers.filter((x) => x.name.toLowerCase().includes(word)) : inGroup.filter((x) => yieldOf(x) >= least && (!raised || (x.pay.up ?? 0) > 0.001));
  const go = (f: () => void) => { setAll(false); f(); };

  return (
    <main className={`wrap ${styles.page}`}>
      <Ways open="dividends" />
      <h1>High dividends get cut more often</h1>
      <p className={styles.intro}>A dividend is money a company pays its owners. {payers.length} of {of} large US stocks pay one.</p>
      <label className={styles.amount}>If I put in <span>$<input inputMode="decimal" autoComplete="off" value={text} maxLength={12} aria-invalid={!amount} onChange={(e) => setText(e.target.value)} onFocus={(e) => e.target.select()} /></span></label>

      <div className={styles.groups} role="group" aria-label="How many warning signs" data-guide="signs">
        {groups.map((g, i) => {
          const usual = usualYield(g);
          return (
            <button key={i} type="button" aria-pressed={group === i} disabled={!g.length} onClick={() => go(() => setGroup(i))}>
              <span>{NAMES[i]}</span>
              <b>{usual === null ? "–" : usd(usual * put)}</b><small>a year, for the usual stock</small>
              <em><strong>{T.odds[i]}</strong> were cut within a year</em>
              <i aria-hidden="true"><i style={{ width: `${T.cut[i]}%` }} /></i>
            </button>
          );
        })}
      </div>
      {others.length > 0 && <button type="button" className={styles.others} aria-pressed={group === null} onClick={() => go(() => setGroup(null))}>{others.length} others, mostly banks, insurers and property <span>Odds not tested</span></button>}

      <section className={styles.found} data-guide="payers" aria-label="The list">
        <label className={styles.look}>Look up a stock <input type="search" autoComplete="off" placeholder="Name or symbol" value={find} maxLength={40} onChange={(e) => go(() => setFind(e.target.value))} /></label>
        {!word && <div className={styles.filters} role="group" aria-label="Narrow the list">
          {LEAST.map((v) => <button key={v} type="button" aria-pressed={least === v} onClick={() => go(() => setLeast(v))}>{v ? `${usd(v * put)} or more a year` : "Any amount"}</button>)}
          <button type="button" aria-pressed={raised} onClick={() => go(() => setRaised(!raised))}>Raised in the past year</button>
        </div>}
        <p className={styles.count} aria-live="polite"><b>{list.length}</b> {list.length === 1 ? "stock" : "stocks"}</p>
        {!list.length && <p>{word ? "None of the stocks that pay a dividend here has that name." : "None left. Tap a smaller amount to see more."}</p>}
        <ul className={styles.list}>{(all ? list : list.slice(0, FEW)).map((x) => <Row key={x.s} x={x} put={put} payers={payers} />)}</ul>
        {!all && list.length > FEW && <button type="button" className={styles.more} onClick={() => setAll(true)}>Show all {list.length}</button>}
        <p className={styles.small}>From A to Z, not best to worst.{failed > 0 && ` ${failed} could not be loaded just now.`}</p>
      </section>

      <details className={styles.how}>
        <summary>How we know</summary>
        <p>We count four warning signs. It pays out more than it earned in a year, or more than the cash that came in. It pays more than 5% of its price a year. Or it was cut in the past three years.</p>
        <p>We tested them on {T.cases.toLocaleString("en-US")} past cases of US companies, {T.from} to {T.to}. “Cut” means at least 10% lower a year later, or stopped. Of dividends above 5% of the price, {T.high} in 100 were cut. Of the others, {T.rest} in 100.</p>
        <p>Companies that have disappeared since are missing from the test, so cuts are likely a bit more common than shown. Banks, insurers and property companies pay by other rules, and we have not tested those.</p>
        <p>Amounts are what a stock pays now over a year, before tax. One-off payments are left out. A company can change its dividend at any time, and the price can fall by more than it pays.</p>
      </details>
      <NotAdvice />
    </main>
  );
}

/** Its profit or cash is not known, so a sign may be missing. */
const unsure = (x: Payer) => x.usual && x.unknown.some((id) => id === "profit" || id === "cash");

function Row({ x, put, payers }: { x: Peer; put: number; payers: Peer[] }) {
  const p = x.pay, signs = said(x), blind = unsure(x), [open, setOpen] = useState(false);
  return (
    <li>
      <details onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>
          <span className={styles.who}><b>{x.name}</b><small>{x.s} · pays {OFTEN[p.times]}{p.varies ? ", amounts vary" : ""}</small></span>
          <span className={styles.sign}>{signs || (x.usual ? "No warning sign" : "Not tested")}{blind && <small>We can’t check them all</small>}</span>
          <span className={styles.pays}><b>{usd(yieldOf(x) * put)}</b><small>a year</small></span>
        </summary>
        <div className={styles.more1}>
          <dl>
            <div><dt>Last payment</dt><dd>{each(p.last)} a share<small>to owners before {day(p.lastDay)}</small></dd></div>
            <div><dt>Against a year ago</dt><dd>{p.varies ? "Changes each time" : p.up === null ? "Not known" : Math.abs(p.up) < 0.001 ? "The same" : `${p.up > 0 ? "Up" : "Down"} ${(Math.abs(p.up) * 100).toFixed(Math.abs(p.up) < 0.1 ? 1 : 0)}%`}</dd></div>
            <div><dt>Last cut</dt><dd>{p.was ? day(p.was) : "None in 3 years"}</dd></div>
            <div><dt>Part of the price</dt><dd>{(yieldOf(x) * 100).toFixed(1)}% a year</dd></div>
          </dl>
          {open && <Alike x={x} put={put} payers={payers} />}
          <p>{p.extra && "One-off payments in the past year are not counted. "}<Link href={`/charts#${encodeURIComponent(x.s)}`} prefetch={false}>Open {x.s} on Charts</Link></p>
        </div>
      </details>
    </li>
  );
}

/** What similar companies pay, those that pay less included. A fixed rule, the same for everyone; nothing about a member is used. */
function Alike({ x, put, payers }: { x: Peer; put: number; payers: Peer[] }) {
  const [all, setAll] = useState(false), same = alike(x, payers);
  if (!same) return <p>We can’t compare this one: we don’t know its {x.about ? "ride" : "industry"} well enough.</p>;
  const rule = `same industry (${x.about[0].toLowerCase()}${x.about.slice(1)}) and about as bumpy (${RIDES[x.ride!].name.toLowerCase()})`;
  if (same.length === 1) return <p>No other stock here has the {rule}.</p>;
  const most = Math.max(...same.map(yieldOf));
  return (
    <section className={styles.alike} aria-label={`Companies like ${x.name}`}>
      <h3>{same.length - 1} {same.length === 2 ? "company" : "companies"} like it</h3>
      <p>{rule[0].toUpperCase() + rule.slice(1)}. What each pays a year on {usd(put)}, from A to Z, those that pay less too.</p>
      <ul>
        {same.filter((y, i) => all || i < PEERS || y === x).map((y) => (
          <li key={y.s} aria-current={y.s === x.s || undefined}>
            <Link href={`/charts#${encodeURIComponent(y.s)}`} prefetch={false}>{y.name}</Link>
            <small>{groupOf(y) === null ? "Signs not tested" : NAMES[groupOf(y)!].replace("3 or more", "3 or more signs")}{unsure(y) && ", not all checked"}</small>
            <i aria-hidden="true"><i style={{ width: `${(yieldOf(y) / most) * 100}%` }} /></i>
            <b>{usd(yieldOf(y) * put)}</b>
          </li>
        ))}
      </ul>
      {!all && same.length > PEERS + 1 && <button type="button" className={styles.more} onClick={() => setAll(true)}>Show all {same.length}</button>}
    </section>
  );
}
