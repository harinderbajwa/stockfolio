"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { ResultsAnswer } from "@/app/api/portfolio/results/route";
import { NotAdvice } from "@/components/not-advice";
import { useTip, type Tip } from "@/components/explain";
import { gapOf, MOVE, type Habit, type HabitId, type Results as Found, type StockResult } from "@/lib/results";
import styles from "./results.module.css";

// "How did I do?": the member's trades next to the S&P 500, which habits cost them money and
// which stocks made the difference. The sums are in src/lib/results.ts.

const usd = (v: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(Math.abs(v));
const change = (v: number) => (Math.round(v) === 0 ? "$0" : `${v < 0 ? "−" : "+"}${usd(v)}`);
const made = (v: number) => (v < 0 ? `lost ${usd(v)}` : `made ${usd(v)}`);
const wouldHave = (v: number) => (v < 0 ? `would have lost ${usd(v)}` : `would have made ${usd(v)}`);
const side = (v: number) => (v < 0 ? "neg" : "pos");
const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const many = (n: number, one: string) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;
const chart = (s: string) => `/charts#${encodeURIComponent(s)}`;
const names = (list: string[]) => list.slice(0, 8).join(", ") + (list.length > 8 ? ` and ${list.length - 8} more` : "");

const jump = `${MOVE * 100}%`;
const HABITS: Record<HabitId, { name: string; tip: Tip }> = {
  quick: { name: "Selling within a month", tip: {
    means: "Stocks you bought and sold again within 31 days, next to the S&P 500 on the same days.",
    todo: "If this keeps costing you, wait a little before you sell something new, and ask what changed about the company." } },
  patient: { name: "Holding for over a year", tip: {
    means: "Stocks you kept for more than a year, whether you still own them or not.",
    todo: "If this helps you, it is a reason to be patient with new purchases too." } },
  jump: { name: "Buying after a big rise", tip: {
    means: `Stocks that had already gone up ${jump} or more in the month before you bought. Automatic buys are not counted.`,
    todo: "If this keeps costing you, try buying in parts over a few weeks instead of all at once." } },
  drop: { name: "Buying after a big fall", tip: {
    means: `Stocks that had fallen ${jump} or more in the month before you bought. Automatic buys are not counted.`,
    todo: "If this keeps costing you, find out why the price fell before you buy." } },
  auto: { name: "Automatic buys", tip: {
    means: "Recurring investments and reinvested dividends, bought without choosing the day.",
    todo: "Compare this with the stocks you picked by hand to see which way works better for you." } },
  soldUp: { name: "Selling stocks that were up", tip: {
    means: "What the shares you sold at a profit did after you sold them, up to today.",
    todo: "If this keeps costing you, try selling only a part and keeping the rest." } },
  soldDown: { name: "Selling stocks that were down", tip: {
    means: "What the shares you sold at a loss did after you sold them, up to today.",
    todo: "If this keeps costing you, ask whether the company got worse or only the price did before you sell." } },
};

/** On its own page, or `inside` the portfolio page. */
export function Results({ inside, plain }: { inside?: boolean; /** leave out what they could do about a habit */ plain?: boolean }) {
  const [got, setGot] = useState<ResultsAnswer | "failed" | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    fetch("/api/portfolio/results", { signal: stop.signal }).then((r) => (r.ok ? r.json() : "failed")).then(setGot).catch(() => { if (!stop.signal.aborted) setGot("failed"); });
    return () => stop.abort();
  }, [tries]);
  const again = () => { setGot(null); setTries((n) => n + 1); };

  const answer = (
    <>
      {got === null ? <p className={styles.wait} role="status">Comparing your trades with the S&amp;P 500. This can take up to a minute the first time.</p>
        : got === "failed" ? <p className="notice error" role="alert">Could not compare your trades. <button type="button" onClick={again}>Try again</button></p>
        : !got.trades ? <NoTrades />
        : <>
            {got.unread.length > 0 && <p className="notice" role="status">Prices for {many(got.unread.length, "stock")} could not be loaded, so {got.unread.length === 1 ? "it is" : "they are"} not counted yet: {names(got.unread)}. <button type="button" onClick={again}>Try again</button></p>}
            {got.results ? <Answer r={got.results} check={got.check} plain={plain} /> : !got.unread.length && <p className="notice">None of your trades can be compared yet. Upload a report that starts on the day you opened the account. <Link href="/account#robinhood">Go to Account</Link></p>}
          </>}
    </>
  );
  if (inside) return <div className={styles.inside}>{answer}</div>;
  return (
    <main className={`wrap ${styles.page}`}>
      <p className={styles.back}><Link href="/portfolio">‹ Portfolio</Link></p>
      <h1>How did I do?</h1>
      {answer}
      <NotAdvice />
    </main>
  );
}

function NoTrades() {
  return (
    <div className={`card ${styles.empty}`}>
      <p>See whether your trades beat simply holding the S&amp;P 500, and which habits cost you money.</p>
      <p>This needs the date and price of each trade, which only Robinhood&apos;s account activity report has. A linked account shows what you own today, not when you bought it.</p>
      <p><Link href="/account#robinhood" className="btn primary">Upload your report</Link></p>
    </div>
  );
}

function Answer({ r, check, plain }: { r: Found; check: string[]; plain?: boolean }) {
  const gap = r.you - r.index, level = Math.abs(gap) < 0.01 * r.put;
  // When one stock decides which side they are on, say so: it says little about the rest.
  const top = r.stocks.reduce((a, b) => (Math.sign(gap) * (b.you - b.index) > Math.sign(gap) * (a.you - a.index) ? b : a));
  const rest = gap - (top.you - top.index), one = !level && r.stocks.length > 2 && Math.sign(rest) !== Math.sign(gap);
  const left = [...new Set([...check, ...r.unpriced])].sort();
  return (
    <>
      <section className={styles.summary} aria-labelledby="answer" data-part="Summary">
        <h2 id="answer" className="sr-only">Summary</h2>
        <div className={`art ${styles.hills}`} aria-hidden="true" />
        <p className={styles.hero}>
          <b>{level ? "About the same" : usd(gap)}</b>
          <span>{level ? "as" : gap < 0 ? "behind" : "ahead of"} the S&amp;P 500</span>
        </p>
        {one && <p className={styles.one}>That comes down to one stock. Without <Link href={chart(top.s)} prefetch={false}>{top.s}</Link>, you would be {usd(rest)} {rest < 0 ? "behind" : "ahead"}.</p>}
      </section>
      <div className={styles.figures}>
        <p><span><i className={styles.mine} aria-hidden="true" /> Your stocks</span><b>{change(r.you)}</b></p>
        <p><span><i className={styles.theirs} aria-hidden="true" /> Same money in the S&amp;P 500</span><b>{change(r.index)}</b></p>
      </div>
      <Line r={r} />
      <p className={styles.fine}>From {day(r.from)} to {day(r.to)}. Each time you bought a stock, we put the same money in an S&amp;P 500 fund, and took it out when you sold. It is rebuilt from your trade report: your reasons and time frames then are not in it.</p>
      {left.length > 0 && <p className={styles.fine}><b>Not counted:</b> {names(left)}. {check.length > 0 && <>Some of your trades may be missing. <Link href="/account#robinhood">Upload a report from the day you opened the account</Link>. </>}{r.unpriced.length > 0 && "For some there is no market price, for example because the stock stopped trading, which can make your result look better or worse than it was."}</p>}

      <Habits habits={r.habits} plain={plain} />
      <Stocks stocks={r.stocks} />

      <details className={styles.how}>
        <summary>How this is counted</summary>
        <p>The S&amp;P 500 fund is SPY, at its closing price on the day of each of your trades. Dividends count on both sides, as cash and not reinvested. Taxes are not counted.</p>
        <p>The oldest shares count as sold first. If you pick which shares to sell, the total stays right, but single habits can be a little off.</p>
        <p>Shares that came or went without a trade, such as transfers, gifts and spin-offs, count at that day&apos;s price. Options and cash are left out.</p>
        <p>What a habit cost is a look at your past, not a prediction. With few trades much of it is luck, so we say when there is too little to go by.</p>
      </details>
    </>
  );
}

const W = 1000, H = 300;

/** Round steps for the scale: 1, 2 or 5 with zeros. */
function steps(lo: number, hi: number): number[] {
  const raw = (hi - lo || 1) / 4, zeros = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].find((n) => n * zeros >= raw)! * zeros;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(Math.abs(v) < step / 2 ? 0 : v);
  return out;
}

/** Both gains over time. Point at it, or use the arrow keys, to read a day. */
function Line({ r }: { r: Found }) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<number | null>(null);
  const pts = r.line, last = pts.length - 1;
  if (last < 1) return null;
  const all = pts.flatMap((p) => [p.you, p.index]), lo = Math.min(0, ...all), hi = Math.max(0, ...all), pad = (hi - lo || 1) * 0.04;
  const t0 = Date.parse(pts[0].day), span = Date.parse(pts[last].day) - t0;
  const x = (i: number) => (Date.parse(pts[i].day) - t0) / span, y = (v: number) => (hi + pad - v) / (hi - lo + 2 * pad);
  const path = (k: "you" | "index") => pts.map((p, i) => `${i ? "L" : "M"}${(x(i) * W).toFixed(1)} ${(y(p[k]) * H).toFixed(1)}`).join("");
  const point = (e: PointerEvent) => {
    const b = box.current!.getBoundingClientRect(), f = (e.clientX - b.left) / b.width;
    setAt(pts.reduce((best, _, i) => (Math.abs(x(i) - f) < Math.abs(x(best) - f) ? i : best), 0));
  };
  const key = (e: KeyboardEvent) => {
    const to = { ArrowLeft: Math.max(0, (at ?? last) - 1), ArrowRight: Math.min(last, (at ?? last) + 1), Home: 0, End: last }[e.key];
    if (to != null) { e.preventDefault(); setAt(to); }
  };
  const p = pts[at ?? last], text = `${day(p.day)}: your stocks ${change(p.you)}, S&P 500 ${change(p.index)}`;
  return (
    <div className={styles.chart}>
      <div className={styles.scale} aria-hidden="true">{steps(lo, hi).map((v) => <span key={v} style={{ top: `${y(v) * 100}%` }}>{change(v)}</span>)}</div>
      <div ref={box} className={styles.plot} tabIndex={0} role="slider" aria-label="Gain over time" aria-valuemin={0} aria-valuemax={last} aria-valuenow={at ?? last} aria-valuetext={text}
        onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}>
        {steps(lo, hi).map((v) => <i key={v} className={v === 0 ? styles.zero : styles.grid} style={{ top: `${y(v) * 100}%` }} />)}
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          <path d={path("index")} className={styles.index} vectorEffect="non-scaling-stroke" />
          <path d={path("you")} className={styles.you} vectorEffect="non-scaling-stroke" />
        </svg>
        <i className={`ball ${styles.dot}`} style={{ left: `${x(at ?? last) * 100}%`, top: `${y(p.you) * 100}%` }} />
        {at != null && <>
          <i className={styles.cross} style={{ left: `${x(at) * 100}%` }} />
          <div className={styles.tip} aria-hidden="true" style={x(at) > 0.5 ? { right: `calc(${(1 - x(at)) * 100}% + 12px)` } : { left: `calc(${x(at) * 100}% + 12px)` }}>
            <small>{day(p.day)}</small>
            <span>Your stocks <b>{change(p.you)}</b></span>
            <span>S&amp;P 500 <b>{change(p.index)}</b></span>
          </div>
        </>}
      </div>
      <div className={styles.ends} aria-hidden="true"><span>{day(pts[0].day)}</span><span>{day(pts[last].day)}</span></div>
    </div>
  );
}

function Habits({ habits, plain }: { habits: Habit[]; plain?: boolean }) {
  const cost = habits.filter((h) => h.verdict === "cost").sort((a, b) => gapOf(a) - gapOf(b));
  const helped = habits.filter((h) => h.verdict === "helped").sort((a, b) => gapOf(b) - gapOf(a));
  const open = habits.filter((h) => !["cost", "helped"].includes(h.verdict));
  if (!habits.length) return null;
  return (
    <section aria-labelledby="habits" data-part="Your habits">
      <h2 id="habits">Your habits</h2>
      <p className={styles.under}>Each one is set against the S&amp;P 500. One trade can count in several, so they do not add up to the total. This is what your trades did, not how well you decided.</p>
      {cost.length > 0 ? <><h3>Cost you money</h3><ul className={styles.habits}>{cost.map((h) => <HabitRow key={h.id} h={h} plain={plain} />)}</ul></>
        : <p>No habit clearly cost you money.</p>}
      {helped.length > 0 && <><h3>Worked for you</h3><ul className={styles.habits}>{helped.map((h) => <HabitRow key={h.id} h={h} plain={plain} />)}</ul></>}
      {open.length > 0 && <><h3>Too close or too few to call</h3><ul className={styles.habits}>{open.map((h) => <HabitRow key={h.id} h={h} plain={plain} />)}</ul></>}
    </section>
  );
}

function HabitRow({ h, plain }: { h: Habit; plain?: boolean }) {
  const { name, tip } = HABITS[h.id], gap = gapOf(h), selling = h.id === "soldUp" || h.id === "soldDown", clear = h.verdict === "cost" || h.verdict === "helped";
  const { area, ask } = useTip(name, plain ? { ...tip, todo: "" } : tip, name);
  const why = h.verdict === "few" ? "Too few trades or stocks to say." : h.verdict === "even" ? "About the same as the S&P 500." : h.verdict === "one" ? `Comes down to one stock, ${h.one}.` : h.one ? `Mostly from ${h.one}.` : "";
  return (
    <li {...area}>
      <div>
        <b>{name}</b>
        <p>
          {selling
            ? <>After {many(h.times, "sale")} in {many(h.stocks, "stock")}, those shares {h.you < 0 ? "lost" : "gained"} another {usd(h.you)}. The money you got for them {wouldHave(h.index)} in the S&amp;P 500.</>
            : <>{many(h.times, "purchase")} in {many(h.stocks, "stock")} {made(h.you)}. The S&amp;P 500 {wouldHave(h.index)}.</>}
          {why && <> <b>{why}</b></>}
        </p>
      </div>
      <strong className={clear ? side(gap) : "muted"}>{clear && <i aria-hidden="true">{gap < 0 ? "▼" : "▲"} </i>}{change(gap)}</strong>
      {ask}
    </li>
  );
}

const FEW = 5;

/** Each stock next to the S&P 500: the ones that cost the most and helped the most, then all of them. */
function Stocks({ stocks }: { stocks: StockResult[] }) {
  const [all, setAll] = useState(false);
  const gap = (x: StockResult) => x.you - x.index, top = Math.max(...stocks.map((x) => Math.abs(gap(x))), 1);
  const short = stocks.length <= 2 * FEW + 2;
  const best = stocks.toReversed();
  const list = all || short ? best : [...best.slice(0, FEW), ...stocks.slice(0, FEW).toReversed()];
  return (
    <section aria-labelledby="stocks" data-part="Your stocks">
      <h2 id="stocks">What made the difference</h2>
      <p className={styles.under}>{short || all ? "Each stock, next to the same money in the S&P 500." : `The ${FEW} stocks that helped most and the ${FEW} that cost most, next to the same money in the S&P 500.`}</p>
      <div className={styles.scroll}>
        <table className={styles.stocks}>
          <thead><tr><th scope="col">Stock</th><th scope="col"><span className="sr-only">Difference as a bar</span></th><th scope="col">You made</th><th scope="col">S&amp;P 500</th><th scope="col">Difference</th></tr></thead>
          <tbody>
            {list.map((x) => (
              <tr key={x.s}>
                <th scope="row"><Link href={chart(x.s)} prefetch={false}>{x.s}</Link>{!x.owns && <small>sold</small>}</th>
                <td><span className={styles.track} aria-hidden="true"><i className={gap(x) < 0 ? styles.loss : styles.profit} style={{ width: `${(Math.abs(gap(x)) / top) * 50}%` }} /></span></td>
                <td>{change(x.you)}</td><td>{change(x.index)}</td><td className={side(gap(x))}>{change(gap(x))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!short && <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${stocks.length}`}</button>}
    </section>
  );
}
