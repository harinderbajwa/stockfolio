import type { Metadata } from "next";
import Link from "next/link";
import { Covered_By_Your_Grace, Special_Gothic, Special_Gothic_Expanded_One } from "next/font/google";
import { redirect } from "next/navigation";
import { emailConfigured } from "@/lib/alerts/email";
import { getCurrentUser } from "@/lib/auth";
import { PARTS_TEST } from "@/lib/chart-rules/parts.js";
import { explainSignal } from "@/lib/chart-rules/plain.js";
import { RISK_TEST } from "@/lib/chart-rules/risk.js";
import { getFeatures } from "@/lib/features";
import styles from "./home.module.css";

export const metadata: Metadata = {
  title: { absolute: "Stockfolio: know what to do with the stocks you own" },
  description:
    "See what each of your stocks is doing and what you can do next, in plain words. We test our signals on past prices and publish the results, including what failed.",
};

// The page looks like a pad of old broker order slips: pink, canary and white copies, printed in one
// blue ink and filled in by hand. The colors and fonts are its own, so the color themes do not apply here.
const text = Special_Gothic({ variable: "--font-slip", subsets: ["latin"] });
const wide = Special_Gothic_Expanded_One({ variable: "--font-wide", subsets: ["latin"], weight: "400" });
const pen = Covered_By_Your_Grace({ variable: "--font-pen", subsets: ["latin"], weight: "400" });

// Made-up companies, so the page never looks like advice on a real stock. The signals and their
// next steps are the app's own words.
const EXAMPLES = [
  { name: "Harbor Foods", owned: true, signal: "Hold", line: "0,30 12,27 24,29 36,22 48,24 60,17 72,19 84,12 96,14 108,8 120,6" },
  { name: "Alder Software", owned: true, signal: "Falling overall", line: "0,6 12,9 24,7 36,14 48,12 60,19 72,16 84,24 96,21 108,29 120,28" },
  { name: "Juniper Motors", owned: false, signal: "Going up, but not cheap today", line: "0,31 12,30 24,26 36,28 48,23 60,24 72,20 84,17 96,11 108,7 120,4" },
];

// What our own tests showed (Dec 2026). Buy signals, warnings and waiting: 2012 to 2026. Shapes: 1995 to 2026.
// Update these when a signal rule changes and is measured again. The app's own notes are in plain.js.
// `a` must be one of ANSWERS: the page prints all of them and circles that one.
const ANSWERS = ["Yes", "A little", "Usually not", "No"] as const;
const TESTS: { q: string; a: (typeof ANSWERS)[number]; text: string }[] = [
  // The first three: 320 other US stocks, 1995 to 2026. See src/lib/chart-rules/risk.js.
  {
    q: "Can we tell you which stocks are more likely to fall hard?",
    a: "Yes",
    text: "About 1 in 3 stocks we call very bumpy fell 20% or more within six months. For the ones we call calm, it was 1 in 12.",
  },
  {
    q: "Can we say how far a price may move?",
    a: "Yes",
    text: `The price three months later was inside our range ${RISK_TEST.inside}% of the time. In the 2008 crash it was ${RISK_TEST.crash}%. The range does not say which way the price will go.`,
  },
  {
    q: "Can we tell which stocks jump when they report earnings?",
    a: "Yes",
    text: "Of stocks that usually move 7% or more around earnings, about 1 in 4 moved over 10% the next time. Of those that usually move less than 2%, about 1 in 100 did.",
  },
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
    a: "A little",
    text: `After six months, a bad case (1 in 20) lost ${PARTS_TEST.parts.bad}% or more, instead of ${PARTS_TEST.once.bad}%. In return, the average gain was smaller: ${PARTS_TEST.parts.gain}% instead of ${PARTS_TEST.once.gain}%.`,
  },
];

/** A loop drawn with a pen around the chosen answer. */
const Loop = () => (
  <svg className={styles.loop} viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
    <path d="M30 5C55-1 97 3 97 20c0 14-28 18-52 17C20 36 2 30 3 18 4 7 34 2 66 7" />
  </svg>
);

export default async function Home() {
  if (await getCurrentUser()) redirect("/charts");
  const { signups } = await getFeatures();
  const join = signups ? (
    <Link href="/signup" className="btn primary">Create a free account</Link>
  ) : (
    <Link href="/login" className="btn primary">Log in</Link>
  );
  return (
    <main className={`${styles.page} ${text.variable} ${wide.variable} ${pen.variable}`}>
      <section className={styles.hero}>
        <div className={`wrap ${styles.top}`}>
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
          <figure className={styles.pad}>
            <ul>
              {EXAMPLES.map((x) => (
                <li key={x.name}>
                  <div className={styles.name}>
                    <span>Stock</span>
                    <b>{x.name}</b>
                    <svg viewBox="0 0 120 36" aria-hidden="true"><polyline points={x.line} /></svg>
                  </div>
                  <p className={styles.own}>
                    <span className={styles.box} data-on={x.owned || undefined} aria-hidden="true" />
                    <span aria-hidden={!x.owned}>You own it</span>
                    <span className={styles.box} data-on={!x.owned || undefined} aria-hidden="true" />
                    <span aria-hidden={x.owned}>Thinking of buying</span>
                  </p>
                  <p className={styles.signal}>{x.signal}</p>
                  <p>{explainSignal(x.signal)?.todo}</p>
                </li>
              ))}
            </ul>
            <figcaption>An example with made-up companies.</figcaption>
          </figure>
        </div>
      </section>

      <section id="tests" className={styles.tests}>
        <div className="wrap">
          <h2>We test our signals and show you the results</h2>
          <p className={styles.lede}>
            We ran our rules on past prices of hundreds of US stocks. We can tell you how rough the ride may be. We cannot tell you if a price will go up.
          </p>
          <dl>
            {TESTS.map((t) => (
              <div key={t.q}>
                <dt>{t.q}</dt>
                <dd className={styles.answer}>
                  <span className="sr-only">{t.a}</span>
                  {ANSWERS.map((a) => (
                    <span key={a} aria-hidden="true" data-on={a === t.a || undefined}>{a}{a === t.a && <Loop />}</span>
                  ))}
                </dd>
                <dd>{t.text}</dd>
              </div>
            ))}
          </dl>
          <details>
            <summary>How we tested, and the limits</summary>
            <p>
              We ran the app’s rules for each past day, using only prices known up to that day, and compared the results with the
              other stocks in the test. The figures for signals, waiting and buying in parts cover 164 large US
              stocks, 2012 to 2026. Chart shapes cover the same stocks, 1995 to 2026. The answers on big falls, price ranges and earnings
              cover 320 other US stocks, 1995 to 2026.
            </p>
            <p>
              All these companies still trade today. Companies that failed are missing, which makes holding look better than it was and big
              falls look rarer.
              Buy signals, waiting and buying in parts were tested only for holding times of a month or more. Day trading signals were not
              tested. Past prices do not tell you what happens next.
            </p>
          </details>
        </div>
      </section>

      <section className={styles.use}>
        <div className="wrap">
          <h2>So what is it good for?</h2>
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
        <div className="wrap">
          <div className={styles.stub}>
            <div>
              <h2>{signups ? "Start with one stock you own" : "Already a member?"}</h2>
              <p>{signups ? "Look up any US stock or ETF. Every signal explains itself, and the technical details are there if you want them." : "Log in to see how your stocks are doing."}</p>
            </div>
            <p className={styles.ctas}>{join}</p>
          </div>
          <p className={styles.small}>For information only. Not investment advice. You can lose money in stocks.</p>
        </div>
      </section>
    </main>
  );
}
