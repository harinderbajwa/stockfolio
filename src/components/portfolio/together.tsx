"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { TOGETHER_TEST } from "@/lib/chart-rules/together";
import type { Line, Together } from "@/lib/portfolio";
import { chart } from "./portfolio";
import styles from "./together.module.css";

// "What moved together": one bar of all their money, with the holdings that went up and down together side by
// side. Worked out by /api/portfolio/together from src/lib/chart-rules/together.js. It never says what to do.

const MOST = 40, SHOWN = 4;
const pct = (v: number) => (v > 0 && v < 0.01 ? "under 1%" : `${Math.round(v * 100)}%`);
type Row = { key: string; look: string; name: string; in: Line[]; part: number };

export function MovedTogether({ lines }: { lines: Line[] }) {
  const known = useMemo(() => lines.filter((l) => l.part != null && l.part > 0).sort((a, b) => b.part! - a.part!), [lines]);
  const asked = known.slice(0, MOST).map((l) => l.s).sort().join(), enough = known.length > 1;
  const [got, setGot] = useState<{ asked: string; is: Together | null; failed?: boolean } | null>(null), [again, setAgain] = useState(0), [every, setEvery] = useState(false);
  useEffect(() => {
    if (!enough) return;
    const stop = new AbortController();
    fetch(`/api/portfolio/together?s=${encodeURIComponent(asked)}`, { signal: stop.signal })
      .then((r) => { if (!r.ok) throw new Error(); return r.json(); }).then((is) => setGot({ asked, is }))
      .catch(() => { if (!stop.signal.aborted) setGot({ asked, is: null, failed: true }); });
    return () => stop.abort();
  }, [asked, enough, again]);

  if (!enough) return null;
  const now = got?.asked === asked ? got : null, t = now?.is;
  if (now && !t && !now.failed) return null;
  const of = (names: string[]) => known.filter((l) => names.includes(l.s)), sum = (a: Line[]) => a.reduce((n, l) => n + l.part!, 0);
  const row = (key: string, look: string, name: string, mine: Line[]): Row => ({ key, look, name, in: mine, part: sum(mine) });
  const groups = (t?.groups ?? []).map((g) => row(g.in.join(), "", g.like ? `Moved most like ${g.like}` : "Moved together", of(g.in))).sort((a, b) => b.part - a.part).map((g, i) => ({ ...g, look: ["one", "two", "three", "four"][i] ?? "more" }));
  const rest = t ? [row("alone", "alone", "Each on its own", of(t.alone)), row("market", "market", "Moved with the whole market", of(t.market)), row("left", "left", "Under a year of prices", [...of(t.left), ...known.slice(MOST)])].filter((r) => r.in.length) : [];
  const top = groups[0], shown = every ? groups : groups.slice(0, SHOWN);
  return (
    <section className={styles.box} aria-label="What moved together" aria-busy={!now}>
      <h2>{!now ? "Checking what moved together…" : now.failed ? "We could not check what moved together" : top ? `${top.in.length} of your ${known.length} holdings moved together: ${pct(top.part)} of your money` : `None of your ${known.length} holdings moved closely together`}</h2>
      {now?.failed && <button type="button" onClick={() => { setGot(null); setAgain((n) => n + 1); }}>Try again</button>}
      {!now?.failed && <div className={styles.bar} aria-hidden="true">
        {/* times 1000, because parts that add up to less than 1 leave room empty */[...groups, ...rest].map((r) => <span key={r.key} className={styles[r.look]} style={{ flexGrow: r.part * 1000 }}>{r.in.map((l) => <i key={l.s} style={{ flexGrow: l.part! * 1000 }}><b>{l.s}</b></i>)}</span>)}
      </div>}
      {t && <>
        <ul>
          {[...shown, ...rest].map((r) => (
            <li key={r.key}>
              <span className={styles.head}><i className={styles[r.look]} aria-hidden="true" /><b>{pct(r.part)}</b> {r.name}</span>
              <span className={styles.in}>{r.in.map((l) => <Link key={l.s} href={chart(l.s)} prefetch={false}>{l.s}</Link>)}</span>
            </li>
          ))}
        </ul>
        {groups.length > SHOWN && <button type="button" onClick={() => setEvery(!every)}>{every ? "Show fewer groups" : `Show ${groups.length - SHOWN} more group${groups.length === SHOWN + 1 ? "" : "s"}`}</button>}
        <details>
          <summary>How we know</summary>
          <p>We take the past year of daily moves, take out what the S&amp;P 500 did, and put holdings together when what is left matches. It does not say why, or which way they go next.</p>
          <p>We tested this on {TOGETHER_TEST.portfolios.toLocaleString("en-US")} random portfolios since {TOGETHER_TEST.from}. From 2019 on, {TOGETHER_TEST.held}% of the groups still moved together a year later.</p>
          <p>The largest companies, such as Apple or Nvidia, are a big part of the S&amp;P 500, so they can look more alone than they are.</p>
        </details>
      </>}
    </section>
  );
}
