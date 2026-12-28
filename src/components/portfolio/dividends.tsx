"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { day, said, usd } from "@/components/dividends/find-dividends";
import styles from "@/components/dividends/dividends.module.css";
import { byMonth, DIVIDEND_TEST, groupOf, type Payer } from "@/lib/chart-rules/dividend";
import type { Line } from "@/lib/portfolio";

// "Dividends" on Portfolio: what their stocks pay over a year if they pay as they did in the past year. The server is asked
// what each stock pays; how many shares they have stays here.

const PART = 60;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function Dividends({ lines }: { lines: Line[] }) {
  const asked = useMemo(() => lines.filter((l) => l.shares).map((l) => l.s).sort().join(), [lines]), without = lines.filter((l) => !l.shares).length;
  const [got, setGot] = useState<{ asked: string; payers: Payer[]; failed: string[] } | null>(null), [broken, setBroken] = useState(false), [tries, setTries] = useState(0);
  useEffect(() => {
    if (!asked) return;
    const stop = new AbortController(), list = asked.split(","), parts = Array.from({ length: Math.ceil(list.length / PART) }, (_, i) => list.slice(i * PART, i * PART + PART));
    Promise.all(parts.map((p) => fetch(`/api/dividends?s=${p.map(encodeURIComponent).join(",")}`, { signal: stop.signal }).then((r) => { if (!r.ok) throw new Error(); return r.json() as Promise<{ payers: Payer[]; failed: string[] }>; })))
      .then((all) => { setBroken(false); setGot({ asked, payers: all.flatMap((x) => x.payers), failed: all.flatMap((x) => x.failed) }); }).catch(() => { if (!stop.signal.aborted) setBroken(true); });
    return () => stop.abort();
  }, [asked, tries]);

  if (!asked) return <p className="muted">Add how many shares you own to see what they pay.</p>;
  if (broken) return <p className="notice" role="status">Could not load the dividends. <button type="button" onClick={() => setTries((n) => n + 1)}>Try again</button></p>;
  if (got?.asked !== asked) return <p className="muted">Looking up what your stocks pay…</p>;

  const shares = new Map(lines.map((l) => [l.s, l.shares ?? 0])), rows = got.payers.map((x) => ({ x, yearly: x.pay.yearly * shares.get(x.s)! })).sort((a, b) => b.yearly - a.yearly);
  const total = rows.reduce((t, r) => t + r.yearly, 0), bars = MONTHS.map((name, i) => ({ name, v: rows.reduce((t, { x }) => t + byMonth(x.pay)[i] * shares.get(x.s)!, 0) })), most = Math.max(...bars.map((b) => b.v), 1);
  const left = [without && `${without} without a share count`, got.failed.length && `${got.failed.join(", ")} could not be loaded`].filter(Boolean).join(", ");

  return (
    <section aria-labelledby="dividends" data-part="Dividends">
      {!rows.length ? <><h2 id="dividends">None of your stocks pays a dividend</h2><p><Link href="/find/dividends">See stocks that do</Link></p></> : (
        <>
          <div className={styles.year}>
            <div>
              <h2 id="dividends">Your stocks pay you</h2>
              <p className={styles.total}>{usd(total)}</p>
              <p>a year, or about {usd(total / 12)} a month, if they pay as they did in the past year.</p>
            </div>
            <ol className={styles.months} aria-label="By month">
              {bars.map(({ name, v }) => <li key={name}><b>{v >= 0.5 ? `$${Math.round(v).toLocaleString("en-US")}` : ""}</b><i aria-hidden="true" style={{ height: `${(v / most) * 130}px` }} />{name}</li>)}
            </ol>
          </div>
          <ul className={styles.list}>
            {rows.map(({ x, yearly }) => {
              const g = groupOf(x);
              return (
                <li key={x.s}>
                  <Link className={styles.row} href={`/charts#${encodeURIComponent(x.s)}`} prefetch={false}>
                    <span className={styles.who}><b>{x.name}</b><small>{x.s} · last on {day(x.pay.lastDay)}</small></span>
                    <span className={styles.sign}>{said(x) || (g === null ? "" : "No warning sign")}{g !== null && <small>{DIVIDEND_TEST.odds[g]} like this were cut within a year</small>}</span>
                    <span className={styles.pays}><b>{usd(yearly)}</b><small>a year</small></span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p className={styles.small}>{left && `Not counted: ${left}. `}Before tax. A month is when you had to own the share. The money usually arrives a few weeks later. One-off payments are left out, and a company can change its dividend at any time. <Link href="/find/dividends">What the warning signs are</Link></p>
    </section>
  );
}
