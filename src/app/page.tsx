import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { emailConfigured } from "@/lib/alerts/email";
import { getCurrentUser } from "@/lib/auth";
import { PARTS_TEST } from "@/lib/chart-rules/parts.js";
import { explainSignal } from "@/lib/chart-rules/plain.js";
import { getFeatures } from "@/lib/features";
import styles from "./home.module.css";

export const metadata: Metadata = {
  title: { absolute: "Stockfolio: know what to do with the stocks you own" },
  description:
    "See what each of your stocks is doing and what you can do next, in plain words. We test our signals on past prices and publish the results, including what failed.",
};

// Made-up companies, so the page never looks like advice on a real stock. The signals and their
// next steps are the app's own words.
const EXAMPLES = [
  { name: "Harbor Foods", owned: true, signal: "Hold", tone: "up", icon: "●", line: "0,30 12,27 24,29 36,22 48,24 60,17 72,19 84,12 96,14 108,8 120,6" },
  { name: "Alder Software", owned: true, signal: "Falling overall", tone: "down", icon: "▼", line: "0,6 12,9 24,7 36,14 48,12 60,19 72,16 84,24 96,21 108,29 120,28" },
  { name: "Juniper Motors", owned: false, signal: "Going up, but not cheap today", tone: "wait", icon: "◷", line: "0,31 12,30 24,26 36,28 48,23 60,24 72,20 84,17 96,11 108,7 120,4" },
];

// What our own tests showed (Dec 2026). Buy signals, warnings and waiting: 2012 to 2026. Shapes: 1995 to 2026.
// Update these when a signal rule changes and is measured again. The app's own notes are in plain.js.
const TESTS = [
  {
    q: "Do stocks do better after our buy signals?",
    a: "No",
    text: "Over the next three months they did about the same as other stocks. A signal describes the chart. It is not a forecast.",
  },
  {
    q: "Is it better to sell when we show a warning?",
    a: "No",
    text: "Selling on long-term warnings and buying back later typically made 10.3% a year. Simply holding made 12.0%. That is why our warnings never tell you to sell.",
  },
  {
    q: "Is it worth waiting for a lower price?",
    a: "Usually not",
    text: "The lower price came within three months only about half the time. People who waited paid 1 to 2% more on average.",
  },
  {
    q: "Do famous chart shapes tell you what comes next?",
    a: "No",
    text: "Stocks did no better after them than at other times. We draw them to help you read a chart, and we say so next to each one.",
  },
  {
    q: "Does buying in parts make a bad start hurt less?",
    a: "Yes, a little",
    text: `After six months, a bad case (1 in 20) lost ${PARTS_TEST.parts.bad}% or more, instead of ${PARTS_TEST.once.bad}%. In return, the average gain was smaller: ${PARTS_TEST.parts.gain}% instead of ${PARTS_TEST.once.gain}%.`,
  },
];

export default async function Home() {
  if (await getCurrentUser()) redirect("/charts");
  const { signups } = await getFeatures();
  const join = signups ? (
    <Link href="/signup" className="btn primary">Create a free account</Link>
  ) : (
    <Link href="/login" className="btn primary">Log in</Link>
  );
  return (
    <main className="wrap">
      <section className={styles.hero}>
        <div>
          <h1>Know what to do with the stocks you own</h1>
          <p className={styles.lede}>
            Stockfolio shows what each stock is doing and what you can do next, in plain words. No trading experience needed.
          </p>
          <p className={styles.ctas}>
            {join}
            <a href="#tests" className="btn">See what we tested</a>
          </p>
          {!signups && <p className={styles.small}>New accounts are by invitation for now.</p>}
        </div>
        <figure className={styles.example}>
          <ul>
            {EXAMPLES.map((x) => {
              const words = explainSignal(x.signal);
              return (
                <li key={x.name} data-tone={x.tone}>
                  <div className={styles.name}>
                    <b>{x.name}</b>
                    <span>{x.owned ? "You own it" : "You are thinking of buying"}</span>
                  </div>
                  <svg viewBox="0 0 120 36" aria-hidden="true"><polyline points={x.line} /></svg>
                  <p className={styles.signal}><span aria-hidden="true">{x.icon}</span> {x.signal}</p>
                  <p className={styles.todo}>{words?.todo}</p>
                </li>
              );
            })}
          </ul>
          <figcaption>An example with made-up companies.</figcaption>
        </figure>
      </section>

      <section id="tests" className={styles.tests}>
        <div className={styles.intro}>
          <h2>We tested our own signals. They did not beat the market.</h2>
          <p>
            So we don’t promise that they will. We ran our rules on past prices of 164 large US stocks, and this is what we found.
          </p>
        </div>
        <dl>
          {TESTS.map((t) => (
            <div key={t.q}>
              <dt>{t.q}</dt>
              <dd className={styles.answer}>{t.a}</dd>
              <dd>{t.text}</dd>
            </div>
          ))}
        </dl>
        <details>
          <summary>How we tested, and the limits</summary>
          <p>
            We ran the app’s rules for each past day, using only prices known up to that day, and compared the results with the
            other stocks in the test. The figures for signals, waiting and buying in parts cover 2012 to 2026. Chart shapes cover 1995 to 2026.
          </p>
          <p>
            All 164 companies still trade today. Companies that failed are missing, which makes holding look better than it was.
            Buy signals, waiting and buying in parts were tested only for holding times of a month or more. Day trading signals were not
            tested. Past prices do not tell you what happens next.
          </p>
        </details>
      </section>

      <section className={styles.use}>
        <h2>So what is it good for?</h2>
        <div className={styles.points}>
          <div>
            <h3>Seeing where you stand</h3>
            <p>Type in your stocks or upload a report from Robinhood. You see what they are worth, how much is in each one, and which need a look.</p>
          </div>
          <div>
            <h3>Staying calm when a stock falls</h3>
            <p>Four questions help you decide: is it just this stock, is there news, how much is at stake, and at what price would you get out?</p>
          </div>
          <div>
            <h3>Buying without guessing the best day</h3>
            <p>
              Split a purchase into three parts, a month apart, or sooner if the price drops.
              {emailConfigured() && " We email you when the next part is due."}
            </p>
          </div>
        </div>
      </section>

      <section className={styles.close}>
        <h2>{signups ? "Start with one stock you own" : "Already a member?"}</h2>
        <p>{signups ? "Look up any US stock or ETF. Every signal explains itself, and the technical details are there if you want them." : "Log in to see how your stocks are doing."}</p>
        <p className={styles.ctas}>{join}</p>
      </section>
      <p className={styles.fine}>For information only. Not investment advice. You can lose money in stocks.</p>
    </main>
  );
}
