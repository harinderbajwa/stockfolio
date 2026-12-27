// What people say about stocks, against our own tests: one a week, the same for everyone, in the Sunday email for
// visitors. Every figure comes from a test we ran; those kept elsewhere in the code are read from there. When a rule is
// measured again, change it here and in TESTS on the home page. Pure data, no I/O.

import { INSIDER_TEST } from "../chart-rules/insiders.js";
import { PARTS_TEST } from "../chart-rules/parts.js";
import { RISK_TEST } from "../chart-rules/risk.js";
import { odds, reached, TIP_TEST } from "../chart-rules/tip.js";

/** How often a stock that usually moves 2% a day reached twice its price within a year. */
const DOUBLED = odds(reached(100, 200, 0.02, 252));

/**
 * `say` is what people say, `big` the figure that answers it, `than` what it is about, `text` what it means, and
 * `counted` what was looked at.
 * @type {{ id: string, say: string, big: string, than: string, text: string, counted: string }[]}
 */
export const CLAIMS = [
  {
    id: "managers", say: "The managers are buying, so it must go up.",
    big: `${INSIDER_TEST.bought} in 100, against ${INSIDER_TEST.without}`, than: "beat the market in the year after a manager bought, against similar stocks without a purchase.",
    text: "A purchase by the boss sounds like proof. It has meant little.",
    counted: `2,000 US companies, ${INSIDER_TEST.from} to ${INSIDER_TEST.to}`,
  },
  {
    id: "double", say: "It will double in a year.",
    big: DOUBLED, than: "is how often a stock that usually moves 2% a day reached twice its price within a year.",
    text: "It happens, and those are the stories we hear. The other times are seldom told.",
    counted: `${TIP_TEST.learned} US stocks, ${TIP_TEST.from} to ${TIP_TEST.to}`,
  },
  {
    id: "beat", say: "Great earnings, so the price jumps.",
    big: "35 in 100 fell", than: "on the day, although profit was more than 15% above what analysts expected.",
    text: "The price already holds what people hope for. Good news can still be less than they hoped.",
    counted: "More than 300 large US companies, 2015 to 2026",
  },
  {
    id: "calm", say: "All stocks are equally risky.",
    big: "1 in 3, against 1 in 12", than: "fell 20% or more within six months: stocks we call very bumpy, against those we call calm.",
    text: "Which way a price goes is hard to know. How rough the ride may be is much easier.",
    counted: `${RISK_TEST.stocks} US stocks, ${RISK_TEST.from} to ${RISK_TEST.to}`,
  },
  {
    id: "turned", say: "The chart turned down. Time to leave.",
    big: "10.3% a year, against 12.0%", than: "Leaving at each long-term turn down and coming back later, against simply holding.",
    text: "Coming back later cost more than leaving had saved.",
    counted: "164 large US stocks, 2012 to 2026",
  },
  {
    id: "shapes", say: "This chart shape always works.",
    big: "No better than any other day", than: "is how stocks did after the famous chart shapes.",
    text: "Shapes help to describe what a price did. They did not tell what came next.",
    counted: "164 large US stocks, 1995 to 2026",
  },
  {
    id: "cheaper", say: "It will be cheaper soon.",
    big: "About half the time", than: "the lower price came within three months.",
    text: "People who waited for it paid 1 to 2% more on average.",
    counted: "164 large US stocks, 2012 to 2026",
  },
  {
    id: "earnings", say: "Every stock goes wild on earnings day.",
    big: "1 in 4, against 1 in 100", than: "moved over 10%: stocks that usually move 7% or more around earnings, against those that usually move less than 2%.",
    text: "Jumpy stocks tend to stay jumpy, and quiet ones quiet.",
    counted: `${RISK_TEST.stocks} US stocks, ${RISK_TEST.from} to ${RISK_TEST.to}`,
  },
  {
    id: "floor", say: "It never falls below that price.",
    big: "52 in 100, against 54", than: "held: prices where it had turned up before, against any other price.",
    text: "A line on a chart shows where people bought before, which says little about the next time.",
    counted: "495 US stocks, 1995 to 2026",
  },
  {
    id: "parts", say: "Buying bit by bit keeps you safe.",
    big: `${PARTS_TEST.parts.bad}% lost, instead of ${PARTS_TEST.once.bad}%`, than: "in a bad half year, the kind that comes 1 time in 20.",
    text: `A little softer, not safe. The average gain was smaller too: ${PARTS_TEST.parts.gain}% instead of ${PARTS_TEST.once.gain}%.`,
    counted: "164 large US stocks, 2012 to 2026",
  },
  {
    id: "range", say: "Nobody knows anything about tomorrow’s price.",
    big: `${RISK_TEST.inside} in 100`, than: "prices were inside the range we gave three months before.",
    text: `So how far a price may move can be told fairly well, but not which way. In the 2008 crash it was ${RISK_TEST.crash} in 100.`,
    counted: `${RISK_TEST.stocks} US stocks, ${RISK_TEST.from} to ${RISK_TEST.to}`,
  },
  {
    id: "rising", say: "It is rising, so it will keep rising.",
    big: "No better than other stocks", than: "in the three months after a rise started up again.",
    text: "A direction tells what a price has done. It is not a forecast.",
    counted: "164 large US stocks, 2012 to 2026",
  },
];

const FIRST = Date.parse("2027-01-03"), WEEK = 7 * 86_400_000;

/** The claim for the week that starts on this Sunday. After the last one the list starts again. @param {string} sunday */
export function claimOf(sunday) {
  const n = Math.round((Date.parse(sunday) - FIRST) / WEEK);
  return CLAIMS[((n % CLAIMS.length) + CLAIMS.length) % CLAIMS.length];
}
