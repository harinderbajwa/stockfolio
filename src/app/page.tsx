import type { Metadata } from "next";
import Image, { getImageProps, type StaticImageData } from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { emailConfigured } from "@/lib/alerts/email";
import { getCurrentUser } from "@/lib/auth";
import { PARTS_TEST } from "@/lib/chart-rules/parts.js";
import { explainSignal } from "@/lib/advice/words.js";
import { RISK_TEST } from "@/lib/chart-rules/risk.js";
import { getFeatures } from "@/lib/features";
import styles from "./home.module.css";
import calm from "./home/calm-or-bumpy.webp";
import ending from "./home/ending.webp";
import jump from "./home/jump.webp";
import landscapeTall from "./home/landscape-tall.webp";
import landscape from "./home/landscape.webp";
import range from "./home/range.webp";

export async function generateMetadata(): Promise<Metadata> {
  if ((await getFeatures()).member_plans) return {
    title: { absolute: "Stockfolio: research in plain words, and a plan that is yours" },
    description: "See what each of your stocks is doing, in plain words. Write down why you own it and what would make you look again, and we watch it for you. We publish our tests, including what failed.",
  };
  return {
    title: { absolute: "Stockfolio: know what to do with the stocks you own" },
    description:
      "See what each of your stocks is doing and what you can do next, in plain words. We test our signals on past prices and publish the results, including what failed.",
  };
}

// The page is one sea green world: hills cut from the real price histories of ten stocks, and a black ball
// for where you stand. The pictures are made by scripts/home-images.py. The colors are the page's own,
// so the color themes do not apply here.

// Made-up companies, so the page never looks like advice on a real stock. The signals and their
// next steps are the app's own words.
const EXAMPLES = [
  { name: "Harbor Foods", owned: true, signal: "Hold", line: "0,30 12,27 24,29 36,22 48,24 60,17 72,19 84,12 96,14 108,8 120,6" },
  { name: "Alder Software", owned: true, signal: "Falling over the last few months", line: "0,6 12,9 24,7 36,14 48,12 60,19 72,16 84,24 96,21 108,29 120,28" },
  { name: "Juniper Motors", owned: false, signal: "Going up, but not cheap today", line: "0,31 12,30 24,26 36,28 48,23 60,24 72,20 84,17 96,11 108,7 120,4" },
];

// The same three where members write their own plans: what we say, and what the member asked us to watch.
const PLANS = [
  { name: "Harbor Foods", line: EXAMPLES[0].line, says: "Rising", plan: "“Look again if sales stop growing.” They still grow, so there is nothing to do today." },
  { name: "Alder Software", line: EXAMPLES[1].line, says: "Falling", plan: "“Look again below $40.” It closed at $38.60, so you get an email: is your reason still true?" },
  { name: "Juniper Motors", line: EXAMPLES[2].line, says: "Rising", plan: "“Look again when it reports. Are orders still growing?” It reports on Thursday, and we will ask you." },
];

// What our own tests showed (Dec 2026). Buy signals, warnings and waiting: 2012 to 2026. Shapes: 1995 to 2026.
// Update these when a signal rule changes and is measured again. The app's own notes are in src/lib/advice/words.js.
// A test with a picture is shown large; the others follow in a list.
type Test = { q: string; a: "Yes" | "A little" | "Usually not" | "No"; text: string; pic?: StaticImageData; alt?: string };
const TESTS: Test[] = [
  // The first three: 320 other US stocks, 1995 to 2026. See src/lib/chart-rules/risk.js.
  {
    q: "Can we tell you which stocks are more likely to fall hard?",
    a: "Yes",
    pic: calm,
    alt: "A black ball on a smooth block, and another among jagged peaks.",
    text: "About 1 in 3 stocks we call very bumpy fell 20% or more within six months. For the ones we call calm, it was 1 in 12.",
  },
  {
    q: "Can we say how far a price may move?",
    a: "Yes",
    pic: range,
    alt: "A black ball in front of rings that grow wider and wider.",
    text: `The price three months later was inside our range ${RISK_TEST.inside}% of the time. In the 2008 crash it was ${RISK_TEST.crash}%. The range does not say which way the price will go.`,
  },
  {
    q: "Can we tell which stocks jump when they report earnings?",
    a: "Yes",
    pic: jump,
    alt: "A row of low, even blocks that suddenly steps up high, with a black ball on top.",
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

/** The big picture: a tall crop for phones, a wide one for everything else. */
function Landscape() {
  const alt = "Soft green hills made of price charts, with a black ball resting on a slope.";
  const { props: tall } = getImageProps({ src: landscapeTall, alt, sizes: "100vw" });
  const { props: img } = getImageProps({ src: landscape, alt, sizes: "100vw", loading: "eager", fetchPriority: "high" });
  return (
    <picture>
      <source media="(max-width: 700px)" srcSet={tall.srcSet} sizes="100vw" />
      <img {...img} alt={alt} />
    </picture>
  );
}

export default async function Home() {
  if (await getCurrentUser()) redirect("/charts");
  const { signups, member_plans } = await getFeatures();
  const join = signups ? (
    <Link href="/signup" className="btn primary">Create a free account</Link>
  ) : (
    <Link href="/login" className="btn primary">Log in</Link>
  );
  return (
    <main className={styles.page}>
      <section className={styles.hero}>
        <Landscape />
        <div className="wrap">
          <h1>{member_plans ? "Know your stocks. Keep to your own plan." : "Know what to do with the stocks you own"}</h1>
          <p className={styles.lede}>{member_plans ? "See what each stock is doing, in plain words. Write down why you own it, and we tell you when it is time to look again." : "See what each stock is doing and what you can do next, in plain words."}</p>
          <p className={styles.ctas}>
            {join}
            <a href="#tests">See what we tested</a>
          </p>
          {!signups && <p className={styles.small}>New accounts are by invitation for now.</p>}
        </div>
      </section>

      <section className={styles.examples}>
        <div className="wrap">
          <ul>
            {member_plans ? PLANS.map((x) => (
              <li key={x.name}>
                <svg viewBox="-3 0 126 36" aria-hidden="true">
                  <polyline points={x.line} />
                  <circle cx="120" cy={x.line.split(",").at(-1)} r="3.4" />
                </svg>
                <p className={styles.small}>{x.name}</p>
                <h2>{x.says}</h2>
                <p>{x.plan}</p>
              </li>
            )) : EXAMPLES.map((x) => (
              <li key={x.name}>
                <svg viewBox="-3 0 126 36" aria-hidden="true">
                  <polyline points={x.line} />
                  <circle cx="120" cy={x.line.split(",").at(-1)} r="3.4" />
                </svg>
                <p className={styles.small}>{x.name}, {x.owned ? "which you own" : "which you might buy"}</p>
                <h2>{x.signal}</h2>
                <p>{explainSignal(x.signal)?.todo}</p>
              </li>
            ))}
          </ul>
          <p className={styles.small}>An example with made-up companies{member_plans && " and plans"}.</p>
        </div>
      </section>

      <section id="tests" className={styles.tests}>
        <div className="wrap">
          <h2>We test {member_plans ? "what we say" : "our signals"} and show you the results</h2>
          <p className={styles.lede}>
            We ran our rules on past prices of hundreds of US stocks. We can tell you how rough the ride may be. We cannot tell you if a price will go up.
          </p>
          <dl className={styles.seen}>
            {TESTS.filter((t) => t.pic).map((t) => (
              <div key={t.q}>
                <dt>{t.q}</dt>
                <dd className={styles.answer}>{t.a}</dd>
                <dd>{t.text}</dd>
                <dd className={styles.pic}><Image src={t.pic!} alt={t.alt ?? ""} sizes="(max-width: 860px) 100vw, 620px" /></dd>
              </div>
            ))}
          </dl>
          <dl className={styles.list}>
            {TESTS.filter((t) => !t.pic).map((t) => (
              <div key={t.q}>
                <dt>{t.q}</dt>
                <dd className={styles.answer}>{t.a}</dd>
                <dd>{t.text}</dd>
              </div>
            ))}
          </dl>
          <p className={styles.live}>
            Those are tests on past prices. We also save new price ranges every week and publish how they turn out. <Link href="/scorecard">See the live scorecard</Link>
          </p>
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
            <p>Type in your stocks or upload a report from Robinhood. You see what they are worth, how much is in each one, and which {member_plans ? "ones you asked to look at again" : "need a look"}.</p>
          </div>
          <div>
            <h3>Staying calm when a stock falls</h3>
            <p>{member_plans ? "You wrote your reason and your next step while you were calm. When something happens, we show you both and ask one question: is it still true?" : "Four questions help you decide: is it just this stock, is there news, how much is at stake, and at what price would you get out?"}</p>
          </div>
          {member_plans ? <div>
            <h3>Learning from your own decisions</h3>
            <p>Every reason and decision is kept with the day and the price. Other members can’t see it. Later you can read what you thought, and what happened.</p>
          </div> : <div>
            <h3>Buying without guessing the best day</h3>
            <p>
              Split a purchase into three parts, a month apart, or sooner if the price drops.
              {emailConfigured() && " We email you when the next part is due."}
            </p>
          </div>}
        </div>
      </section>

      <section className={styles.close}>
        <div className="wrap">
          <h2>{signups ? "Start with one stock you own" : "Already a member?"}</h2>
          <p className={styles.lede}>{signups ? `Look up any US stock or ETF. Every ${member_plans ? "point" : "signal"} explains itself, and the technical details are there if you want them.` : "Log in to see how your stocks are doing."}</p>
          <p className={styles.ctas}>{join}</p>
        </div>
        <Image src={ending} alt="" sizes="100vw" />
        <p className={`wrap ${styles.fine}`}>For information only. Not investment advice. You can lose money in stocks. <Link href="/privacy">Privacy</Link></p>
      </section>
    </main>
  );
}
