"use client";

import { useEffect, useState } from "react";
import type { MomentsAnswer } from "@/app/api/portfolio/moments/route";
import { FAR, MARKET_FAR, MOMENTS, NEAR } from "@/lib/moments";
import styles from "./decisions.module.css";

// What was known at the moments they bought and sold, counted, with a line for how common it is on any day.

const NAMES = { buy: "When you buy", sell: "When you sell" };
const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
const pct = (x: number) => `${Math.round(x * 100)}%`;

export function Moments() {
  const [got, setGot] = useState<MomentsAnswer | "failed" | null>(null), [tries, setTries] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    fetch("/api/portfolio/moments", { signal: stop.signal }).then((r) => (r.ok ? r.json() : "failed")).then(setGot).catch(() => { if (!stop.signal.aborted) setGot("failed"); });
    return () => stop.abort();
  }, [tries]);
  if (got === null) return null;
  const again = <button type="button" onClick={() => { setGot(null); setTries((n) => n + 1); }}>Try again</button>;
  if (got === "failed") return <p className="notice error" role="alert">Could not count your trades. {again}</p>;
  if (!got.sides.length) return null;
  return (
    <div className={styles.page}>
      <section className={styles.sums} aria-label="When you buy and sell">
        {got.sides.map((side) => (
          <div key={side.kind}>
            <h2>{NAMES[side.kind]} <small>{side.kind === "buy" ? many(side.choices, "purchase", "purchases") : many(side.choices, "sale", "sales")}, {many(side.stocks, "stock", "stocks")}</small></h2>
            <p className={styles.under}>{[side.choices > side.noted && `${side.choices - side.noted} from your report`, side.noted > 0 && `${side.noted} you recorded`].filter(Boolean).join(", ")}. All worked out later from prices.</p>
            <ul className={styles.moments}>
              {side.list.map((m) => (
                <li key={m.id}>
                  <span>{MOMENTS[m.id]}</span><b>{m.n} of {m.of}</b>
                  <span className={styles.dots} aria-hidden="true"><i style={{ width: pct(m.n / m.of) }} /><u style={{ left: pct(m.any) }} /></span><small>Any day: {pct(m.any)}</small>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
      {(got.unread > 0 || got.noReports) && <p className="notice">{got.noReports ? "Earnings dates could not be loaded." : `Prices of ${many(got.unread, "stock", "stocks")} could not be loaded.`} {again}</p>}
      <details className={styles.how}>
        <summary>How we count this</summary>
        <p>This counts what was going on when you traded, not how good a decision was. So trades from your report and decisions you recorded can stand together here.</p>
        <p>The bar is how often it was so when you traded. The line is how common it was on any day of the year before, for the same stocks. With few trades, a gap between the two can be chance.</p>
        <p>We use the close before the day you traded. Close to its high means within {pct(NEAR)} of it, far below means {pct(FAR)} or more, and for the S&amp;P 500 {pct(MARKET_FAR)} or more. The date of a report may not have been set yet when you traded.</p>
        <p>Several trades of one stock on one day count once. Recurring investments are left out. Each count needs at least 5 trades.</p>
      </details>
    </div>
  );
}
