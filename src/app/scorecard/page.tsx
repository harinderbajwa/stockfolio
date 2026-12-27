import type { Metadata } from "next";
import Link from "next/link";
import { NotAdvice } from "@/components/not-advice";
import { EVENT_TEST, MONTH, WEEK } from "@/lib/chart-rules/events.js";
import { QUARTER, RIDES, RISK_TEST } from "@/lib/chart-rules/risk.js";
import { QUESTIONS } from "@/lib/chart-rules/find.js";
import { getFoundScore } from "@/lib/find";
import { getScorecard, getStockRanges, SPANS, STOCK_ROWS, STOCKS, type Group, type Span, type StockRange } from "@/lib/scorecard";
import styles from "./scorecard.module.css";

export const metadata: Metadata = {
  title: "Scorecard",
  description: "Every week we save price ranges for about 500 large US stocks and publish how often the price ended up inside them.",
};

/** How often a range should hold, in percent, and the weeks to wait before reading much into a score. */
const AIM = 80, ENOUGH_WEEKS = 8;
/** Weeks shown in the week-by-week picture. */
const WEEKS = 26;
const NAMES: Record<Span, string> = { [WEEK]: "In a week", [MONTH]: "In a month", [QUARTER]: "In three months" };
const SHORT: Record<Span, string> = { [WEEK]: "A week", [MONTH]: "A month", [QUARTER]: "3 months" };
const REPORT = { yes: "Earnings report expected", no: "No report expected", unknown: "Report date not known yet" } as const;
const RESULT = { inside: "Inside", above: "Above", below: "Below", missing: "No price found" } as const;
const STOCK_NAMES = new Map(STOCKS);

const count = (n: number) => n.toLocaleString("en-US");
const day = (d: string, year = true) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(year && { year: "numeric" }), timeZone: "UTC" });
/** 0.953 as −4.7%, from a part of the starting price. */
const change = (part: number) => {
  const v = (part - 1) * 100, digits = Math.abs(v) < 9.95 ? 1 : 0;
  return `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(digits)}%`;
};
const ahead = (span: Span) => NAMES[span].replace("In", "for");
const checked = (g: Group) => g.inside + g.above + g.below;
const share = (g: Group) => Math.round((100 * g.inside) / checked(g));

/** About when a range made on this day is over: weekdays only, so a holiday makes it a day later. */
function due(made: string, span: number) {
  const d = new Date(`${made}T12:00:00Z`);
  for (let n = 0; n < span;) { d.setUTCDate(d.getUTCDate() + 1); if (d.getUTCDay() % 6) n++; }
  return d.toISOString().slice(0, 10);
}

/** "81% of 1,498", or a dash before there is a result. */
function Cell({ g }: { g?: Group }) {
  return <td>{g && checked(g) ? <><b>{share(g)}%</b> <small>of {count(checked(g))}</small></> : <span className="muted">–</span>}</td>;
}

function Split({ title, rows, spans = SPANS }: { title: string; spans?: readonly Span[]; rows: { name: string; of: (Group | undefined)[] }[] }) {
  return (
    <div className={styles.scroll}>
      <table className={styles.table}>
        <thead><tr><th scope="col">{title}</th>{spans.map((s) => <th scope="col" key={s}>{SHORT[s]}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.name}><th scope="row">{r.name}</th>{r.of.map((g, i) => <Cell key={i} g={g} />)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

/** One dot for each week of saved ranges, against the line we aim for. */
function Weeks({ span, weeks }: { span: Span; weeks: Group[] }) {
  if (weeks.length < 2) return null;
  const shown = weeks.slice(-WEEKS);
  return (
    <figure className={styles.weeks}>
      <figcaption>{NAMES[span]}</figcaption>
      <div className={styles.plot} aria-hidden="true">
        <span className={styles.aim} style={{ bottom: `${AIM}%` }}><small>{AIM}%</small></span>
        {shown.map((g) => (
          <span key={g.made_on} className={styles.week}>
            <i style={{ bottom: `${share(g)}%` }} />
            <em>{day(g.made_on!)}: {share(g)}% inside</em>
          </span>
        ))}
      </div>
      <p className={styles.axis} aria-hidden="true"><span>{day(shown[0].made_on!, false)}</span><span>{day(shown.at(-1)!.made_on!, false)}</span></p>
    </figure>
  );
}

function StockTable({ rows }: { rows: StockRange[] }) {
  return (
    <div className={styles.scroll}>
      <table className={styles.table}>
        <thead><tr><th scope="col">Saved</th><th scope="col">Range</th><th scope="col">Ended</th><th scope="col">Result</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.made_on + r.span}>
              <th scope="row">{day(r.made_on)} <small>{ahead(r.span)}</small></th>
              <td>{change(r.low)} to {change(r.high)}</td>
              <td>{r.ended ? change(r.ended) : <span className="muted">–</span>}</td>
              <td>{r.result ? <span className={r.result === "inside" ? styles.in : styles.out}>{RESULT[r.result]}</span> : <>Open <small>until about {day(due(r.made_on, r.span), false)}</small></>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function ScorecardPage({ searchParams }: PageProps<"/scorecard">) {
  const { stock } = await searchParams;
  const sym = typeof stock === "string" ? stock.trim().toUpperCase().replace(".", "-").slice(0, 16) : "";
  const known = STOCK_NAMES.has(sym);
  const [card, mine, ...lists] = await Promise.all([getScorecard(), known ? getStockRanges(sym) : null, ...QUESTIONS.map((q) => getFoundScore(q.bit))]);
  const groups = card?.groups ?? [];
  const find = (by: Group["by"], span: Span, more: Partial<Group> = {}) =>
    groups.find((g) => g.by === by && g.span === span && Object.entries(more).every(([k, v]) => g[k as keyof Group] === v));
  const all = SPANS.map((s) => find("all", s));
  const weeks = SPANS.map((s) => groups.filter((g) => g.by === "week" && g.span === s && checked(g)).sort((a, b) => (a.made_on! < b.made_on! ? -1 : 1)));
  const started = all.find((g) => g)?.first, anyResult = all.some((g) => g && checked(g)), missing = all.reduce((t, g) => t + (g?.missing ?? 0), 0);

  return (
    <main className={`wrap ${styles.page}`}>
      <h1>How often our price ranges are right</h1>
      <p className={styles.lede}>
        Every week we save how far {count(STOCKS.length)} large US stocks may move, and later check where each price ended up. We aim to be right {AIM / 10} times in 10. Right much more often would mean our ranges are too wide to be useful.
      </p>

      <section aria-labelledby="live" data-part="Live score">
        <h2 id="live">Live score</h2>
        <p className={styles.note}>
          {started ? `Ranges saved since ${day(started)}, before anyone knew how they would end.` : "We have not saved the first ranges yet. The score starts at zero, and past tests are not counted in it."}
        </p>
        <div className={styles.scores}>
          {SPANS.map((s, i) => {
            const g = all[i], n = g ? checked(g) : 0;
            return (
              <div key={s}>
                <h3>{NAMES[s]}</h3>
                <p className={styles.big}>{g && n ? `${share(g)}%` : <span>No results yet</span>}</p>
                {g && n > 0 && <p>{count(g.inside)} of {count(n)} ended inside the range. {count(g.above)} ended above it and {count(g.below)} below.</p>}
                {g && n > 0 && g.weeks < ENOUGH_WEEKS && <p className={styles.early}>From {g.weeks === 1 ? "1 week" : `${g.weeks} weeks`} of ranges. Too early to judge.</p>}
                {g && n === 0 && <p>{count(g.saved)} ranges saved. The first results come around {day(due(g.first, s))}.</p>}
                {g && <p className="muted">A typical range is {change(g.low)} to {change(g.high)}.</p>}
              </div>
            );
          })}
        </div>
        {anyResult && (
          <p className={styles.note}>
            Stocks often rise and fall together, so one bad week can pull a score down a lot. Many weeks say more than many stocks.
            {missing > 0 && ` For ${count(missing)} ranges we found no price at the end, for example because the company was bought. They are not in the score.`}
          </p>
        )}
        {weeks.some((w) => w.length > 1) && (
          <>
            <h3 className={styles.sub}>Week by week</h3>
            <p className={styles.note}>Each dot is the share of one week’s ranges that held. The dashed line is what we aim for.</p>
            <div className={styles.plots}>{SPANS.map((s, i) => <Weeks key={s} span={s} weeks={weeks[i]} />)}</div>
            <details className={styles.more}>
              <summary>The same as a table</summary>
              <Split title="Saved on" rows={[...new Set(weeks.flat().map((g) => g.made_on!))].sort().reverse().map((d) => ({ name: day(d), of: SPANS.map((s) => find("week", s, { made_on: d })) }))} />
            </details>
          </>
        )}
      </section>

      {lists[0]?.first_day && (
        <section aria-labelledby="lists" data-part="Lists">
          <h2 id="lists">Lists of “Find stocks”</h2>
          <p className={styles.note}>
            Every week we save which stocks each question of “Find stocks” is true for. This is how the usual stock on each list did in the three months after, next to all {count(STOCKS.length)}.
            {!lists.some((l) => l?.weeks) && ` The first results come around ${day(due(lists[0].first_day, QUARTER))}.`}
          </p>
          {lists.some((l) => l?.weeks) && (
            <div className={styles.scroll}>
              <table className={styles.table}>
                <thead><tr><th scope="col">Question</th><th scope="col">The list</th><th scope="col">All stocks</th><th scope="col">Weeks the list did better</th></tr></thead>
                <tbody>
                  {QUESTIONS.map((q, i) => {
                    const l = lists[i];
                    return <tr key={q.id}><th scope="row">{q.name}</th><td>{l?.list ? change(l.list) : "–"}</td><td>{l?.everyone ? change(l.everyone) : "–"}</td><td>{l?.weeks ? `${l.better} of ${l.weeks}` : "–"}</td></tr>;
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {anyResult && (
        <section aria-labelledby="where" data-part="Where it works">
          <h2 id="where">Where it works better or worse</h2>
          <Split title="How bumpy the stock is" rows={RIDES.map((r, i) => ({ name: r.name, of: SPANS.map((s) => find("ride", s, { ride: i })) }))} />
          <Split title="Earnings report in that time" spans={[WEEK, MONTH]} rows={(["no", "yes", "unknown"] as const).map((id) => ({ name: REPORT[id], of: ([WEEK, MONTH] as const).map((s) => find("report", s, { report: id })) }))} />
          <p className={styles.note}>
            A report can make a price jump. When a company has not set the date, our week and month ranges assume that no report comes. If one comes anyway, we still count the result. Three-month ranges do not look at report dates.
          </p>
        </section>
      )}

      {!!card?.misses.length && (
        <section aria-labelledby="misses" data-part="Biggest misses">
          <h2 id="misses">Our biggest misses</h2>
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead><tr><th scope="col">Stock</th><th scope="col">Saved</th><th scope="col">Range</th><th scope="col">Ended</th></tr></thead>
              <tbody>
                {card.misses.map((m) => (
                  <tr key={m.symbol + m.made_on + m.span}>
                    <th scope="row">{m.symbol} <small>{STOCK_NAMES.get(m.symbol)}</small></th>
                    <td>{day(m.made_on)} <small>{ahead(m.span)}</small></td><td>{change(m.low)} to {change(m.high)}</td><td><b>{change(m.ended)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section id="stock" aria-labelledby="look" data-part="Look up a stock">
        <h2 id="look">Look up a stock</h2>
        <p className={styles.note}>See the ranges we saved for it, including the ones still open.</p>
        <form action="/scorecard#stock" className={styles.find}>
          <label htmlFor="ticker">Ticker</label>
          <input id="ticker" name="stock" defaultValue={sym} key={sym} placeholder="AAPL" autoComplete="off" autoCapitalize="characters" maxLength={16} />
          <button type="submit">Show</button>
        </form>
        {sym && !known && <p>We do not keep score for {sym}. The list has {count(STOCKS.length)} large US companies and no funds.</p>}
        {known && <h3 className={styles.sub}>{STOCK_NAMES.get(sym)} ({sym})</h3>}
        {known && (!mine ? <p>We could not load its ranges right now.</p> : !mine.length ? <p>No ranges saved yet.</p> : <StockTable rows={mine} />)}
        {mine?.length === STOCK_ROWS && <p className={styles.note}>The latest {STOCK_ROWS} ranges.</p>}
      </section>

      <section aria-labelledby="past" data-part="Past tests">
        <h2 id="past">What past prices showed</h2>
        <p className={styles.note}>
          This is not part of the live score. Before we showed these ranges to anyone, we ran the same formula on old prices. A formula can look better on the past than it turns out to be, which is why we keep the live score.
        </p>
        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead><tr><th scope="col">Past test</th><th scope="col">Inside the range</th><th scope="col">In 2008</th></tr></thead>
            <tbody>
              <tr><th scope="row">A week, with a report</th><td>{EVENT_TEST.week.report}%</td><td>{EVENT_TEST.crash}%</td></tr>
              <tr><th scope="row">A week, without one</th><td>{EVENT_TEST.week.none}%</td><td>–</td></tr>
              <tr><th scope="row">A month, with a report</th><td>{EVENT_TEST.month.report}%</td><td>–</td></tr>
              <tr><th scope="row">A month, without one</th><td>{EVENT_TEST.month.none}%</td><td>–</td></tr>
              <tr><th scope="row">Three months</th><td>{RISK_TEST.inside}%</td><td>{RISK_TEST.crash}%</td></tr>
            </tbody>
          </table>
        </div>
        <p className={styles.note}>
          The week and month were tested on {EVENT_TEST.stocks} large US stocks, {EVENT_TEST.from} to {EVENT_TEST.to}, and three months on {RISK_TEST.stocks} other US stocks, {RISK_TEST.from} to {RISK_TEST.to}. The tests for a week and a month took every report date as known in advance. In real life companies often set the date late, so expect the live score to be lower. Companies that failed are missing from the tests, which also makes them look a little better.
        </p>
      </section>

      <section aria-labelledby="rules" data-part="How we score">
        <h2 id="rules">How we keep score</h2>
        <ul className={styles.rules}>
          <li>The list is fixed: the {count(STOCKS.length)} stocks of the companies in the S&amp;P 500 in December 2026. We do not drop a stock because it did badly.</li>
          <li>Once a week, after the market closes, we save a range for a week, a month and three months ahead. That is 5, 21 and 63 trading days. They come from the same formula as the ranges members see.</li>
          <li>We compare only the closing price on the last day. The price may have left the range in between and come back.</li>
          <li>Ranges are kept as a change from the starting price, without dividends. Stock splits do not affect the result.</li>
          <li>The site cannot change or delete a saved range. If we improve the formula, old results stay in the score.</li>
          <li>A stock with too little history gets no range, so it has nothing to score.</li>
        </ul>
        <p className={styles.note}>The ranges say how far a price may move, not which way. We also tested <Link href="/scorecard/evidence">what comes after the evidence disagrees</Link>.</p>
        <NotAdvice />
      </section>
    </main>
  );
}
