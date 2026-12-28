"use client";

import { useState } from "react";
import { usd } from "@/components/dividends/find-dividends";
import styles from "@/components/dividends/dividends.module.css";
import { groupOf, type Payer } from "@/lib/chart-rules/dividend";

// The five stocks that pay a member most, what another number of shares would pay, and what the total leans on. Plain
// arithmetic on their own records: it never says how many to own. Nothing typed here is saved or leaves the browser.

const TOP = 5, MOST = 1e7;
const count = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 3 });
const read = (text: string) => { const n = Number(text.replace(/,/g, "")); return text.trim() && n >= 0 && n <= MOST ? n : null; };

/** `rows` holds every payer they own, `own` its shares and `yearly` what those pay in a year. */
export function TopPayers({ rows, total }: { rows: { x: Payer; own: number; yearly: number }[]; total: number }) {
  const [typed, setTyped] = useState<Record<string, string>>({}), [added, setAdded] = useState<string[]>([]);
  const sorted = [...rows].sort((a, b) => b.yearly - a.yearly), top = sorted.slice(0, TOP), rest = sorted.slice(TOP).filter((r) => !added.includes(r.x.s));
  const shown = [...top, ...added.flatMap((s) => sorted.find((r) => r.x.s === s) ?? [])].map((r) => {
    const text = typed[r.x.s], shares = text === undefined ? r.own : read(text);
    return { ...r, text: text ?? count(r.own), shares, would: (shares ?? r.own) * r.x.pay.yearly };
  });
  const most = Math.max(...shown.map((r) => Math.max(r.yearly, r.would)), 0.01), changed = shown.some((r) => r.would !== r.yearly), would = total + shown.reduce((t, r) => t + r.would - r.yearly, 0);
  const sum = top.reduce((t, r) => t + r.yearly, 0), signs = rows.filter((r) => groupOf(r.x)), risky = signs.reduce((t, r) => t + r.yearly, 0), first = top[0];

  return (
    <section className={styles.top} aria-labelledby="top-payers">
      <h3 className={styles.next} id="top-payers">{rows.length > TOP ? `${TOP} stocks bring in ${usd(sum)} of your ${usd(total)}` : "Who pays you most"}</h3>
      <p>Change the shares to see what another number would pay.</p>
      <ol>
        {shown.map(({ x, own, yearly, text, shares, would }) => {
          const more = (shares ?? own) - own;
          return (
            <li key={x.s}>
              <span className={styles.who}><b>{x.name}</b><small>{x.s} · you own {count(own)}</small></span>
              <label><input inputMode="decimal" autoComplete="off" maxLength={12} aria-label={`Shares of ${x.name}`} aria-invalid={shares === null} value={text} onChange={(e) => setTyped({ ...typed, [x.s]: e.target.value })} onFocus={(e) => e.target.select()} /> shares</label>
              <span className={styles.bar}>
                <i aria-hidden="true"><i style={{ width: `${(would / most) * 100}%` }} />{more !== 0 && <em style={{ left: `${(yearly / most) * 100}%` }} />}</i>
                <span><b>{usd(would)}</b> a year</span>
                {shares === null ? <small>Enter a number of shares</small> : more !== 0 && <small>{usd(Math.abs(would - yearly))} {more > 0 ? "more" : "less"} · {count(Math.abs(more))} {more > 0 ? "more" : "fewer"} shares, worth about {usd(Math.abs(more) * x.price)}</small>}
              </span>
            </li>
          );
        })}
      </ol>
      <div className={styles.try}>
        {rest.length > 0 && (
          <select aria-label="Try another stock you own" value="" onChange={(e) => setAdded([...added, e.target.value])}>
            <option value="" disabled>Try another stock you own</option>
            {[...rest].sort((a, b) => a.x.name.localeCompare(b.x.name, "en")).map(({ x }) => <option key={x.s} value={x.s}>{x.name}</option>)}
          </select>
        )}
        {changed && <p role="status">All together <b>{usd(would)}</b> a year instead of {usd(total)}. <button type="button" onClick={() => setTyped({})}>Back to what I own</button></p>}
      </div>
      {rows.length > 1 && (
        <dl className={styles.leans}>
          <div><dt>If {first.x.name} stopped paying</dt><dd>{usd(total - first.yearly)}</dd><dd>a year instead of {usd(total)}</dd></div>
          <div><dt>From stocks with a warning sign</dt><dd>{usd(risky)}</dd><dd>{signs.length ? `a year, from ${signs.length} ${signs.length === 1 ? "stock" : "stocks"}` : "a year"}</dd></div>
        </dl>
      )}
    </section>
  );
}
