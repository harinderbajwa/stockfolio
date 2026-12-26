import type { Metadata } from "next";
import Link from "next/link";
import { NotAdvice } from "@/components/not-advice";
import { CONFLICT_TEST } from "@/lib/chart-rules/conflict.js";
import { NO_PRICES, NO_REPORTS, ON_REPORT, RESULTS, type Fact } from "@/lib/conflict-results";
import styles from "./evidence.module.css";

export const metadata: Metadata = {
  title: "When the evidence disagrees",
  description: "What stock prices did after company figures and prices pointed different ways, 2012 to 2025, including where it made no difference.",
};

const count = (n: number) => n.toLocaleString("en-US");
const percent = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(1)}%`;

const Way = ({ fact, but }: { fact: Fact; but?: string }) => (
  <span className={styles.fact}>
    <svg viewBox="0 0 16 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={fact.up ? "M8 21V4m-6 6 6-7 6 7" : "M8 3v17m-6-6 6 7 6-7"} /></svg>
    <span>{but && <i>{but} </i>}{fact.text}</span>
  </span>
);

/** A number out of 100, with a bar on a scale from 0 to 100. */
const Of100 = ({ n, label }: { n: number; label: string }) => (
  <td><small className={styles.label}>{label}</small><span className={styles.bar} aria-hidden="true"><i style={{ width: `${n}%` }} /></span><b>{n}</b><small> in 100</small></td>
);

export default function EvidencePage() {
  const { from, to } = CONFLICT_TEST;
  return (
    <main className={`wrap ${styles.page}`}>
      <p><Link href="/scorecard">Scorecard</Link></p>
      <h1>When the evidence disagrees, what comes next?</h1>
      <p className={styles.lede}>Nothing you can count on. We looked at four kinds of disagreement from {from} to {to}. A year later, none of them had made a dependable difference to the price.</p>

      <section aria-labelledby="after" data-part="What came next">
        <h2 id="after">What came next</h2>
        <p className={styles.note}>Fewer than 50 in 100 beat the S&amp;P 500 in every row. That is normal, because a few big winners pull the index up.</p>
        {RESULTS.map((p) => (
          <div key={p.id} className={styles.pair}>
            <h3>{p.title}</h3>
            <table>
              <thead><tr><th scope="col">The two facts</th><th scope="col">Beat the S&amp;P 500 over the next year</th><th scope="col">Very large move within three months</th><th scope="col">Cases</th></tr></thead>
              <tbody>
                {p.cases.map((c) => (
                  <tr key={c.a.text + c.b.text}>
                    <th scope="row"><Way fact={c.a} /><Way fact={c.b} but={c.agree ? "and" : "but"} /></th>
                    <Of100 n={c.ahead} label="Beat the S&P 500" /><Of100 n={c.big} label="Very large move" />
                    <td className={styles.n}>{count(c.n)}<small className={styles.label}> cases</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p><b>A year later:</b> no dependable difference.</p>
            <p><b>Within three months:</b> {p.big}</p>
          </div>
        ))}
        <p className={styles.note}>Most of those stocks were jumpy to begin with. Measured against each stock’s own usual swings, one difference was left, and only just: companies doing badly while their price fell made an unusually large move in about 4 of 100 cases, the others in the first table in 2 or 3.</p>
      </section>

      <section aria-labelledby="tag" data-part="Reports and price tags">
        <h2 id="tag">Do expensive stocks fall harder on a bad report?</h2>
        <p className={styles.note}>Not in our test. After a miss, cheaper stocks fell a little more. A well-known <a href="https://ideas.repec.org/a/spr/reaccs/v7y2002i2d10.1023_a1020294523516.html" target="_blank" rel="noopener noreferrer">study from 2002</a> found the opposite for growth stocks. It covers other years and sorts companies in another way.</p>
        <table className={styles.small}>
          <thead><tr><th scope="col">The report</th><th scope="col">Average move against the S&amp;P 500</th><th scope="col">Reports</th></tr></thead>
          <tbody>{ON_REPORT.map((r) => <tr key={r.text}><th scope="row">{r.text}</th><td><b>{percent(r.move)}</b></td><td className={styles.n}>{count(r.n)}</td></tr>)}</tbody>
        </table>
        <p>The gap after a miss held up in both halves of the years. After better results we found no dependable gap in the average.</p>
      </section>

      <section aria-labelledby="how" data-part="How we tested">
        <h2 id="how">How we tested, and the limits</h2>
        <ul>
          <li><b>Companies that are gone count too.</b> If one was bought or failed, we use prices from SEC files, up to its last one. About {NO_PRICES} in 100 cases still have no price.</li>
          <li><b>Except for earnings reports.</b> We have no old forecasts for companies that are gone. That leaves out about {NO_REPORTS} in 100, often companies that failed or were bought, and can make a miss look less bad than it was.</li>
          <li><b>Only what was known then.</b> We used company figures filed by June 30 of each year, and each earnings report on its own day. A few analyst forecasts may have been corrected later.</li>
          <li><b>The rules came first.</b> We wrote down what counts before looking. A difference had to be clear across the years, and point the same way in {from} to 2018 and 2019 to {to}.</li>
          <li><b>Luck still plays a part.</b> With shuffled results, about 1 comparison in 190 passed. We made about 70.</li>
          <li><b>“Not dependable” is not “none”.</b> A small difference could be hidden in the ups and downs of {to - from + 1} years.</li>
          <li><b>Close to the card, not the same.</b> For years past, a price counts as rising or falling after a move of over 5% in a year. The card on Charts reads highs and lows. The price tag here uses three of its four comparisons.</li>
          <li><b>A very large move</b> means ending three months more than 25 points above or below the S&amp;P 500. For reports, we count from the day after, and only when the price moved 3% or more on it.</li>
        </ul>
        <NotAdvice />
      </section>
    </main>
  );
}
