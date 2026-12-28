"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import type { TaxAnswer } from "@/app/api/portfolio/tax/route";
import type { Quote } from "@/lib/portfolio";
import { countdown, daysTo, lastDay, trapped, type Blocked, type Buy, type TaxDates } from "@/lib/tax-dates.mjs";
import { chart, usd } from "./portfolio";
import { Asks, SalesTax, TaxToday, useAnswers } from "./tax-today";
import styles from "./tax.module.css";

// "Tax dates" on Portfolio: what this year's sales come to, where the 30-day rule blocks a loss, and which shares are
// about to pass one year. It counts and shows dates. It never says what to do with a stock.

const FEW = 6;
/** With the year only when the day is far away. */
const day = (d: string, today: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(Math.abs(daysTo(today, d)) > 300 && { year: "numeric" }) });
const shares = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: n < 10 ? 2 : 0 })} ${n === 1 ? "share" : "shares"}`;
const list = (names: string[]) => (names.length > 8 ? `${names.slice(0, 8).join(", ")} and ${names.length - 8} more` : names.join(", "));
const money = (n: number) => usd(n, 0);

/** What the member's uploaded trades say about their taxes, and a way to ask again after a failure. */
export function useTaxAnswer() {
  const [got, setGot] = useState<TaxAnswer | "failed" | null>(null), [tries, setTries] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    fetch("/api/portfolio/tax", { signal: stop.signal }).then((r) => (r.ok ? r.json() : "failed")).then(setGot).catch(() => { if (!stop.signal.aborted) setGot("failed"); });
    return () => stop.abort();
  }, [tries]);
  return [got, () => { setGot(null); setTries((n) => n + 1); }] as const;
}

export function TaxTab({ quotes }: { quotes: Record<string, Quote> | null }) {
  const [got, again] = useTaxAnswer();
  if (got === null) return <p className="muted" role="status">Going through your trades…</p>;
  if (got === "failed") return <p className="notice error" role="alert">Could not read your trades. <button type="button" onClick={again}>Try again</button></p>;
  if (!got.tax) return (
    <div className="card">
      <h2>Two dates that change your taxes</h2>
      <p>The day a stock has been yours for over a year, and the 30 days around a sale at a loss. We watch both, across your accounts.</p>
      <p>This needs the day of each purchase, which only Robinhood&apos;s account activity report has.</p>
      <p><Link href="/account#robinhood" className="btn primary">{got.off.length ? "Switch on your accounts" : "Upload your report"}</Link></p>
    </div>
  );
  return <Dates got={got} tax={got.tax} quotes={quotes} />;
}

function Dates({ got, tax, quotes }: { got: TaxAnswer; tax: TaxDates; quotes: Record<string, Quote> | null }) {
  const today = got.today, now = today.slice(0, 4), years = Object.keys(tax.years).sort(), before = String(Number(now) - 1);
  const [year, setYear] = useState(!tax.years[now] && tax.years[before] ? before : now); // in January, last year is still the one to file
  const y = tax.years[year] ?? { gains: 0, losses: 0, blocked: 0, short: 0, long: 0, unknown: [] as string[] }, last = lastDay(Number(now));
  const [picked, pick] = useAnswers();
  const price = (s: string) => quotes?.[s]?.price ?? null;
  const caught = trapped(tax, price, got.today).filter((t) => t.loss >= 1), open = tax.open.filter((o) => o.loss >= 1), blocked = tax.blocked.filter((b) => b.day.startsWith(year) && b.later + b.gone >= 1);
  const next = countdown(tax.lots, got.today);
  const notes = [got.check.length && `${list(got.check)}: the trades do not add up, so some may be missing`, tax.undated.length && `${list(tax.undated)}: some shares came without a price or the day they were bought`,
    y.unknown.length && `${list(y.unknown)}: sold in ${year}, but we don’t know what was paid`, got.off.length && `${list(got.off)}: switched off on your account page`].filter(Boolean);

  return (
    <div className={styles.page} data-part="Taxes">
      <section aria-labelledby="tax-year">
        <div className={styles.head}>
          <h2 id="tax-year">Your sales in {year}</h2>
          {years.length > 1 && <select aria-label="Year" value={year} onChange={(e) => setYear(e.target.value)}>{[...new Set([...years, now])].sort().reverse().map((x) => <option key={x}>{x}</option>)}</select>}
        </div>
        <Asks {...picked} pick={pick} />
        <dl className={styles.sums}>
          <div className={styles.up}><dt>Gains you took</dt><dd>{y.gains >= 1 && "+"}{money(y.gains)}</dd></div>
          <div className={styles.down}><dt>Losses you took</dt><dd>{y.losses >= 1 && "−"}{money(y.losses)}</dd></div>
          {y.blocked >= 1 && <div><dt>More losses, blocked</dt><dd>{money(y.blocked)}</dd><dd>by the 30-day rule below</dd></div>}
          <SalesTax year={year} now={year === now} sales={{ short: y.short, long: y.long }} status={picked.status} income={picked.income} />
        </dl>
        {year === now && got.today.slice(5) >= "11-01" && got.today <= last && <p className={styles.under}>A sale counts for {now} up to {day(last, today)}, the last trading day.</p>}
      </section>

      <TaxToday tax={tax} price={price} today={today} day={(d) => day(d, today)} picked={picked} pick={pick} />

      <section aria-labelledby="tax-trap">
        <h2 id="tax-trap">The 30-day trap</h2>
        <p className={styles.under}>A loss is blocked when the same stock is bought within 30 days before or after the sale. In any of your accounts, also automatically.</p>
        {!caught.length && !open.length && !blocked.length ? <p className={styles.clear}>{quotes || !tax.recent.length ? "None of your stocks is caught in it." : "Loading prices…"}</p> : (
          <ul className={styles.rows}>
            {caught.map((t) => <Row key={`c${t.s}`} s={t.s} tag="Now" what={<>{bought(t.last, today)}. {shares(t.shares)} you had before {t.shares === 1 ? "is" : "are"} below what you paid.</>} big={money(t.loss)} small={`blocked if sold before ${day(t.free, today)}`} />)}
            {open.map((o) => <Row key={`o${o.s}`} s={o.s} tag="Open" what={<>Sold at a loss on {day(o.day, today)}. A purchase before {day(o.free, today)} would block it.</>} big={money(o.loss)} small={`safe from ${day(o.free, today)}`} />)}
            {blocked.map((b) => <Row key={`b${b.s}${b.day}${b.account}`} s={b.s} tag="Blocked" what={<>Sold on {day(b.day, today)}. {bought(b.by[0], today)}{b.by.length > 1 && `, and ${b.by.length - 1} more ${b.by.length === 2 ? "time" : "times"}`}.</>} big={money(b.later + b.gone)} small={fate(b)} />)}
          </ul>
        )}
      </section>

      <section aria-labelledby="tax-next">
        <h2 id="tax-next">Next to pass one year</h2>
        <p className={styles.under}>A gain on shares held for over a year is usually <a href="https://www.irs.gov/taxtopics/tc409" target="_blank" rel="noreferrer">taxed at a lower rate</a>.</p>
        {!next.length ? <p className={styles.clear}>{tax.lots.length ? "All your shares have passed it." : "No shares with a known purchase day."}</p> : <Countdown next={next} price={price} today={today} />}
      </section>

      <details className={styles.fine}>
        <summary>How we count, and what we can’t see</summary>
        <p>This is not tax advice. The form your broker sends (1099-B) and your tax return decide. US federal rules only.</p>
        <p>Your newest trade here is from {day(got.newest!, today)}. Later ones show once you <Link href="/account#robinhood">upload a new report</Link>.</p>
        <p>We count the oldest shares as sold first, which is Robinhood’s default. If you picked others, these figures are off.</p>
        <p>Not seen: accounts you have not added, your spouse’s purchases, options, and funds so alike that the IRS may treat them as the same. All of these can <a href="https://www.investor.gov/introduction-investing/investing-basics/glossary/wash-sales" target="_blank" rel="noreferrer">block a loss</a> too.</p>
        <p>A blocked loss is added to the price of the new shares, so it counts when those are sold. Bought in an IRA, it is gone. Sales inside an IRA are left out.</p>
        {notes.length > 0 && <p><b>Left out:</b> {notes.join(". ")}.</p>}
      </details>
    </div>
  );
}

const bought = (b: Buy, today: string) => `${b.auto ? "Bought automatically" : "Bought"} on ${day(b.day, today)}${b.account === "Individual" ? "" : ` in your ${b.account}`}`;
const fate = (b: Blocked) => (b.gone < 1 ? "added to the new shares’ price" : b.later < 1 ? "gone, bought in an IRA" : `${money(b.gone)} of it gone, bought in an IRA`);

function Row({ s, tag, what, big, small }: { s: string; tag: "Now" | "Open" | "Blocked"; what: ReactNode; big: string; small: string }) {
  return (
    <li>
      <Link href={chart(s)} prefetch={false}>
        <span className={styles.who}><b>{s}</b><small data-tag={tag}>{tag}</small></span>
        <span className={styles.what}>{what}</span>
        <span className={styles.big}><b>{big}</b><small>{small}</small></span>
      </Link>
    </li>
  );
}

function Countdown({ next, price, today }: { next: ReturnType<typeof countdown>; price: (s: string) => number | null; today: string }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className={styles.rows}>
        {(all ? next : next.slice(0, FEW)).map((n) => {
          const p = price(n.s), gain = p == null ? null : n.shares * p - n.cost;
          return (
            <li key={n.s}>
              <Link href={chart(n.s)} prefetch={false}>
                <span className={styles.who}><b>{n.s}</b></span>
                <span className={styles.what}>{shares(n.shares)} {n.day === n.to ? `on ${day(n.day, today)}` : `from ${day(n.day, today)} to ${day(n.to, today)}`}{gain != null && Math.abs(gain) >= 1 && `, now ${gain > 0 ? "up" : "down"} ${money(Math.abs(gain))}`}
                  <i className={styles.bar} aria-hidden="true"><i style={{ width: `${(n.over / n.all) * 100}%` }} /><i style={{ width: `${(n.shares / n.all) * 100}%` }} /></i>
                  <small>{n.over > 0 ? `${shares(n.over)} of ${n.all.toLocaleString("en-US", { maximumFractionDigits: 2 })} already over a year` : "None over a year yet"}</small></span>
                <span className={styles.big}><b>{n.days}</b><small>{n.days === 1 ? "day" : "days"} to go</small></span>
              </Link>
            </li>
          );
        })}
      </ul>
      {next.length > FEW && !all && <button type="button" className={styles.more} onClick={() => setAll(true)}>Show all {next.length}</button>}
    </>
  );
}
