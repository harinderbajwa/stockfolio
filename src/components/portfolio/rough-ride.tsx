"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { MARKET_FALL, MIX_TEST } from "@/lib/chart-rules/risk";
import type { Line, MixRisk } from "@/lib/portfolio";
import styles from "./portfolio.module.css";

// "How rough could it get?": what a market fall may cost, the likely worth in three months and
// which stocks carry the risk. Worked out by /api/portfolio/risk from src/lib/chart-rules/risk.js.

const MOST = 40, ROWS = 5;
const usd = (v: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(v);
/** Estimates in round figures: every digit would look too exact. */
const about = (v: number) => usd(Number(v.toPrecision(v < 1000 ? 2 : 3)));
const pct = (v: number) => (v > 0 && v < 0.01 ? "<1%" : `${Math.round(v * 100)}%`);

export function RoughRide({ lines, worth, empty = null }: { lines: Line[]; worth: number; /** shown until, or instead of, the answer */ empty?: ReactNode }) {
  // Whole percents, so that a price moving a little does not ask again.
  const asked = useMemo(
    () => lines.filter((l) => l.part != null && l.part >= 0.005).sort((a, b) => b.part! - a.part!).slice(0, MOST).map((l) => `${l.s}:${Math.round(l.part! * 100)}`).sort().join(),
    [lines],
  );
  const [got, setGot] = useState<{ asked: string; risk: MixRisk | null } | null>(null);
  useEffect(() => {
    if (!asked) return;
    const stop = new AbortController();
    fetch(`/api/portfolio/risk?s=${encodeURIComponent(asked)}`, { signal: stop.signal })
      .then((r) => (r.ok ? r.json() : null)).then((risk) => setGot({ asked, risk })).catch(() => {});
    return () => stop.abort();
  }, [asked]);

  const r = got?.risk;
  if (!r || !worth) return empty; // the rest of the page works without it
  const top = r.risk[0], most = Math.max(...r.risk.map((x) => Math.max(x.share, x.part)));
  const stands = r.risk.length > 1 && top.share >= top.part * 1.25 && top.share >= 0.15;
  return (
    <section aria-labelledby="rough" data-part="How rough">
      <h2 id="rough">How rough could it get?</h2>
      <div className={styles.rough}>
        <div>
          <h3>If the whole market falls {pct(MARKET_FALL)}</h3>
          <p className={styles.big}>Down about {about(-r.fall * worth)}</p>
          <p>What you own may fall about {pct(-r.fall)}, going by how it moved with the market this past year.</p>
        </div>
        <div>
          <h3>Likely worth in three months</h3>
          <p className={styles.big}>{about(r.low * worth)} <span>to</span> {about(r.high * worth)}</p>
          <p>A range like this has been right about 8 times in 10.</p>
        </div>
        {r.risk.length > 1 && (
          <div>
            <h3>Where your ups and downs come from</h3>
            <ul>
              {r.risk.slice(0, ROWS).map((x) => (
                <li key={x.s}>
                  <Link href={`/charts#${encodeURIComponent(x.s)}`} prefetch={false}>{x.s}</Link>
                  <span className={styles.bars} aria-hidden="true"><i style={{ width: `${(Math.max(0, x.share) / most) * 100}%` }} /><i style={{ width: `${(x.part / most) * 100}%` }} /></span>
                  <span>{pct(Math.max(0, x.share))}<span className="sr-only"> of the ups and downs, {pct(x.part)} of your money</span></span>
                </li>
              ))}
            </ul>
            <p className={styles.dots} aria-hidden="true"><span><i />Share of the ups and downs</span><span><i />Share of your money</span></p>
            {stands && <p>{top.s} is {pct(top.part)} of your money but {pct(top.share)} of the ups and downs.</p>}
          </div>
        )}
      </div>
      <details className={styles.how}>
        <summary>How we know</summary>
        <p>We tested this on random mixes of US stocks, 1995 to 2026. The range held {MIX_TEST.inside}% of the time, and less often around the 2008 crash. The stock that carried the most risk did so again the next year {MIX_TEST.again}% of the time.</p>
        <p>For market falls we looked at {MIX_TEST.falls} since 1998. The average guess was within 10 points in {MIX_TEST.close} of them. It was far off in 2000 to 2002, when mostly technology stocks fell.</p>
        <p>This says how much the value may move, not which way. A real fall can be deeper than {pct(MARKET_FALL)}: in 2008 the market lost more than half.{r.left.length > 0 && ` Not included, because they have traded for less than a year: ${r.left.join(", ")}.`}</p>
      </details>
    </section>
  );
}
