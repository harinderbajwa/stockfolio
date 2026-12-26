"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { reallyOwned, type Inside, type Owned } from "@/lib/inside";
import type { Line, Quote } from "@/lib/portfolio";
import { listed } from "@/lib/shared-reasons";
import { chart } from "./portfolio";
import styles from "./inside.module.css";

// "Inside your funds": how much of each company they own once their funds are opened up. It adds up, and
// never says whether that is too much. The sums are in src/lib/inside.ts.

const SHOWN = 6, PHONE = 3, MORE = 20;
/** Parts through funds from which a company is listed, and is worth the headline. */
const LEAST = 0.005, TELLS = 0.02;
const pct = (v: number) => (v < 0.01 ? "under 1%" : `${Math.round(v * 100)}%`);
/** The part through funds, so that it adds up with the rounded parts beside it. */
const rest = (x: Owned) => { const n = Math.round((x.direct + x.through) * 100) - Math.round(x.direct * 100); return n < 1 ? "under 1%" : `${n}%`; };
const date = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export function InsideFunds({ lines, quotes }: { lines: Line[]; quotes: Record<string, Quote> | null }) {
  const asked = useMemo(() => lines.filter((l) => l.part).map((l) => l.s).sort().join(), [lines]);
  const [got, setGot] = useState<{ asked: string; is: Inside | null } | null>(null), [every, setEvery] = useState(false);
  useEffect(() => {
    if (!asked) return;
    const stop = new AbortController();
    fetch(`/api/portfolio/inside?s=${encodeURIComponent(asked)}`, { signal: stop.signal })
      .then((r) => (r.ok ? r.json() : null)).then((is) => setGot({ asked, is })).catch(() => {});
    return () => stop.abort();
  }, [asked]);

  const inside = got?.asked === asked ? got.is : null;
  if (!inside) return null; // no funds, or the rest of the page works without it
  const all = reallyOwned(inside, lines).filter((x) => x.through >= LEAST);
  if (!all.length) return null;
  const most = all[0].direct + all[0].through, lead = all.reduce((a, b) => (b.through > a.through ? b : a)), sum = lead.direct + lead.through, shown = all.slice(0, every ? MORE : SHOWN);
  const funds = Object.entries(inside.funds), closed = lines.filter((l) => l.part && quotes?.[l.s]?.fund && !inside.funds[l.s]).map((l) => l.s);
  const twins = inside.alike.slice(0, 3);
  return (
    <section className={styles.box} aria-label="Inside your funds">
      <h2>{lead.through < TELLS ? "Inside your funds" : lead.direct > 0 ? `${lead.name} is ${pct(sum)} of your money, not ${pct(lead.direct)}` : `Your funds put ${pct(sum)} of your money in ${lead.name}`}</h2>
      <p className={styles.key} aria-hidden="true"><span><i />Owned directly</span><span><i />Through funds</span></p>
      <ul className={every ? undefined : styles.few}>
        {shown.map((x) => (
          <li key={x.s}>
            <Link href={chart(x.s)} prefetch={false}>{x.name}</Link>
            <b>{pct(x.direct + x.through)}</b>
            <span className={styles.bar} aria-hidden="true">{x.direct > 0 && <i style={{ width: `${(x.direct / most) * 100}%` }} />}<i className={styles.via} style={{ width: `${(x.through / most) * 100}%` }} /></span>
            <small>{x.direct > 0 && `${pct(x.direct)} directly, ${rest(x)} `}through {x.funds.length > 3 ? `${x.funds.length} funds` : listed(x.funds)}</small>
          </li>
        ))}
      </ul>
      {twins.length > 0 && <p>{twins.map((t) => `${t.funds[0]} and ${t.funds[1]} are ${pct(t.part)} the same.`).join(" ")}</p>}
      {all.length > PHONE && <button type="button" className={all.length > SHOWN ? undefined : styles.phone} onClick={() => setEvery(!every)}>{every ? "Show fewer" : "Show more companies"}</button>}
      <details>
        <summary>How we know</summary>
        <p>Each fund tells the SEC what it holds. {funds.map(([f, x], i) => <span key={f}>{i > 0 && ", "}<a href={x.report} target="_blank" rel="noreferrer">{f}</a> ({date(x.day)})</span>)}.</p>
        <p>These reports come out months later, so today’s numbers differ a little. From one report to the next, a company’s part of a fund usually changed by about a tenth.</p>
        {closed.length > 0 && <p>Not opened, because we have no report: {listed(closed)}.</p>}
      </details>
    </section>
  );
}
