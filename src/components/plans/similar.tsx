"use client";

import { useEffect, useRef, useState } from "react";
import { SIMILAR_TEST } from "@/lib/chart-rules/similar";
import { shortName } from "@/lib/chart-rules/points";
import type { Look, Similar } from "@/lib/similar";
import type { Facts } from "./facts";

// What followed for all past cases like this company, those that vanished counted too, and one example from each year.
// It loads when it comes near the screen, because the prices of 14 stocks are read for it.

const kept = new Map<string, Similar | null>();
const percent = (v: number | null) => v === null ? "unknown" : Math.abs(v) < 0.005 ? "0%" : `${v < 0 ? "−" : "+"}${Math.abs(v * 100).toFixed(0)}%`;
const money = (m: number) => (m >= 1000 ? `$${(m / 1000).toFixed(m < 9950 ? 1 : 0)} billion` : `$${m.toFixed(0)} million`);
const about = (v: number) => percent(Math.round(v) / 100);
/** The stored band of a move, for an example whose price we cannot read. */
const within = ([low, high]: [number | null, number | null]) => (low === null ? `below ${about(high!)}` : high === null ? `above ${about(low)}` : `${about(low)} to ${about(high)}`);
const CLOSE = 50; // when the middle score is lower, there is no close match
/** What became of the matches since. */
const SINCE = [["trading", "still trading"], ["bought", "bought since"], ["bankrupt", "bankrupt since"], ["left", "left the market"], ["silent", "stopped reporting"]] as const;
const ENDED = { bought: "It was bought", bankrupt: "It went bankrupt", left: "It left the stock market", silent: "It stopped reporting" };
const month = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
const EDGES = [-80, -60, -40, -20, 0, 20, 40, 60, 80, 100]; // between the bars, as in chart-rules/similar.js

/** Each figure the way it is shown, for then and now. */
const SAY: Record<keyof Look, { name: string; /** left out on a phone */ more: string; text: (l: Look) => string }> = {
  business: { name: "Business score", more: ", from 0 to 100", text: (l) => (l.business === null ? "unknown" : l.business.toFixed(0)) },
  size: { name: "Yearly sales", more: "", text: (l) => (l.size === null ? "unknown" : money(l.size)) },
  tag: { name: "Price tag", more: ", next to similar companies", text: (l) => (l.tag === null ? "unknown" : l.tag >= 7 ? "cheaper" : l.tag <= 2 ? "more expensive" : "about average") },
  past: { name: "Past year vs S&P 500", more: "", text: (l) => percent(l.past) },
  quarter: { name: "3 months vs S&P 500", more: "", text: (l) => percent(l.quarter) },
  swing: { name: "Usual day", more: ", up or down", text: (l) => (l.swing === null ? "unknown" : `${(l.swing * 100).toFixed(1)}%`) },
};

export function SimilarPast({ x }: { x: Facts }) {
  const rated = !x.basic && !x.fundItself && !!(x.compared as { letter?: string } | null | undefined)?.letter;
  const [got, setGot] = useState<Similar | null | "failed" | undefined>(() => kept.get(x.sym)), [tries, setTries] = useState(0), box = useRef<HTMLElement>(null), sym = x.sym;
  useEffect(() => {
    if (!rated || got !== undefined || !box.current) return;
    const stop = new AbortController();
    const seen = new IntersectionObserver((e) => {
      if (!e.some((i) => i.isIntersecting)) return;
      seen.disconnect();
      fetch(`/api/similar/${encodeURIComponent(sym)}`, { signal: stop.signal })
        .then(async (r) => { if (!r.ok) throw new Error(); const s = (await r.json()) as Similar | null; kept.set(sym, s); setGot(s); })
        .catch(() => { if (!stop.signal.aborted) setGot("failed"); });
    }, { rootMargin: "300px" });
    seen.observe(box.current);
    return () => { seen.disconnect(); stop.abort(); };
  }, [rated, got, sym, tries]);
  if (!rated || got === null) return null;
  return (
    <section ref={box} className="pl-past-cases" aria-label="Similar past situations" aria-busy={got === undefined}>
      {got === undefined ? <div className="pl-saw"><h2>Similar past situations</h2><p>Looking for the closest match in each past year…</p></div>
        : got === "failed" ? <div className="pl-saw"><h2>Similar past situations</h2><p>We could not load these. <button type="button" className="link" onClick={() => { setGot(undefined); setTries(tries + 1); }}>Try again</button></p></div>
          : <Cases s={got} sym={sym} name={shortName(x.name, sym)} />}
    </section>
  );
}

/** A share as balls out of ten. */
function Ten({ n, of, what }: { n: number; of: number; what: string }) {
  const ten = Math.round((n / of) * 10);
  return <p className="pl-ten"><span aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <i key={i} className={i < ten ? "on" : undefined} />)}</span><b>{ten} in 10</b> {what}</p>;
}

function Cases({ s, sym, name }: { s: Similar; sym: string; name: string }) {
  const { matches, all } = s, behind = (v: number) => { const n = Math.abs(Math.round(v)); return n ? `${n} point${n === 1 ? "" : "s"} ${v < 0 ? "behind" : "ahead"}` : "about the same"; }, [year, setYear] = useState(() => matches.reduce((a, b) => (b.like > a.like ? b : a)).year), m = matches.find((q) => q.year === year)!, end = m.after ? m.after.year : m.band ? (m.band[1] ?? 1) <= 0 ? -1 : 1 : null;
  const lost = all.found - all.priced, since = SINCE.filter(([k]) => all.since[k]), loose = matches.map((q) => q.like).sort((a, b) => a - b)[matches.length >> 1] < CLOSE, most = Math.max(...all.bars);
  return (
    <>
      <div className="pl-saw">
        <h2>Similar past situations</h2>
        <p className="pl-point">Stocks like {name}, one year later</p>
        <Ten n={all.rose} of={all.priced} what="went up" />
        <Ten n={all.beat} of={all.priced} what="beat the S&amp;P 500" />
        <p>$100 in a typical one became <b>${100 + Math.round(all.middle)}</b>. In the S&amp;P 500: <b>${100 + all.index}</b>.</p>
      </div>
      <div className="pl-all">
        <h3>How far {all.priced} stocks moved in a year</h3>
        <p>Each bar counts stocks. Half ended between {about(all.low)} and {about(all.high)}.</p>
        <div className="pl-spread" role="img" aria-label={`Of ${all.priced} stocks, ${all.rose} rose and ${all.priced - all.rose} fell over the next year.`}>
          {all.bars.map((n, i) => <span key={i}><b>{n || ""}</b><i className={i < 5 ? "down" : "up"} style={{ height: `${(n / most) * 64}px` }} /></span>)}
        </div>
        <div className="pl-ends" aria-hidden="true">{EDGES.map((v, i) => <span key={v} className={i % 2 ? "odd" : undefined} style={{ left: `${((i + 1) / 11) * 100}%` }}>{v ? percent(v / 100) : "0%"}</span>)}</div>
        <p className="pl-sides" aria-hidden="true"><span className="down">Lost money</span><span className="up">Made money</span></p>
        <h3>What became of the companies</h3>
        <div className="pl-found" aria-hidden="true">{since.map(([k]) => <i key={k} className={k} style={{ flexGrow: all.since[k] }} />)}</div>
        <p className="pl-key">{since.map(([k, t]) => <span key={k}><i className={k} aria-hidden="true" /><b>{all.since[k]}</b> {t}</span>)}</p>
        <p className="pl-like"><b>“Like {name}”</b> means a similar business score and yearly sales.</p>
      </div>
      <div className="pl-each">
        <h3>{loose ? "No close match" : "Closest matches"}</h3>
        <p>100 means an exact match.</p>
      </div>
      <div className="pl-years" role="group" aria-label="One example for each year">
        {matches.map((q) => (
          <button key={q.year} type="button" aria-pressed={q.year === year} onClick={() => setYear(q.year)} aria-label={`${q.year}, ${shortName(q.name, q.symbol)}, similarity score ${q.like}`}>
            <span aria-hidden="true"><i style={{ height: `${Math.max(3, q.like)}%` }} /></span><b>{q.like}</b><small className="pl-who">{q.symbol}</small><small>{q.year}</small>
          </button>
        ))}
      </div>
      <div className="pl-case">
        <div role="status">
          <h3>{shortName(m.name, m.symbol)}, June 30, {m.year}</h3>
          <dl className={m.after ? "pl-then" : "pl-then band"}>
            <dt>One year later</dt>
            <dd className={end === null || Math.abs(end) < 0.005 ? undefined : end < 0 ? "down" : "up"}><b>{m.after ? percent(m.after.year) : m.band ? within(m.band) : "unknown"}</b> {m.symbol}</dd>
            <dd><b>{percent(m.after ? m.after.marketYear : m.market / 100)}</b> S&amp;P 500</dd>
          </dl>
          {m.after ? <>
            {m.ended && <p>{ENDED[m.ended[0]]} in {month(m.ended[1])}.{m.ended[1] <= `${m.year + 1}-06-30` && " Its last price counts."}</p>}
            <p className="pl-soon">After three months: {percent(m.after.quarter)}, S&amp;P 500 {percent(m.after.marketQuarter)}.</p></>
            : <p>We can’t read its daily prices right now.</p>}
          {m.nameNow && <p>Now called {shortName(m.nameNow, m.symbol)}.</p>}
          <p className="pl-links"><a href={m.report} target="_blank" rel="noopener noreferrer">Its SEC report from then</a>{m.live && <a href={`#${encodeURIComponent(m.symbol)}`} onClick={() => scrollTo(0, 0)}>Its chart now</a>}</p>
        </div>
        <table>
          <thead><tr><th scope="col">Why it matched: {m.alike.length} of {s.compared.length} close</th><th scope="col">{m.symbol} then</th><th scope="col">{sym} now</th></tr></thead>
          <tbody>
            {s.compared.map((id) => { const say = SAY[id as keyof Look], same = m.alike.includes(id);
              return <tr key={id} className={same ? undefined : "apart"}><th scope="row"><i aria-hidden="true" />{say.name}<span className="pl-more">{say.more}</span><span className="sr-only">{same ? ", close" : ", different"}</span></th><td>{say.text(m.look)}</td><td>{say.text(s.now)}</td></tr>; })}
          </tbody>
        </table>
        <details>
          <summary>What is missing, and how we match</summary>
          <div>
            <p><b>It doesn’t predict.</b> We tried this on {SIMILAR_TEST.cases.toLocaleString("en-US")} cases from {SIMILAR_TEST.from} to {SIMILAR_TEST.to}, using only earlier years. How the matches did said nothing about how the stock itself did against the S&amp;P 500.</p>
            <p><b>Most stocks trail the S&amp;P 500.</b> For all {s.base.cases.toLocaleString("en-US")} past cases with a price, the middle was {behind(s.base.against)}, so compare with that.</p>
            <p><b>Companies that are gone count too.</b> {s.soon} of {all.found} were bought, went bankrupt or left the market within the year. Then the last price counts. Their prices come from SEC files, which matched known prices within 2 points in 98% of 12,570 tests.</p>
            {lost > 0 && <p><b>{lost} have no price.</b> If all of them had done worse than the rest, the typical result would be about {about(all.worst)}; if all had done better, about {about(all.best)}.</p>}
            <p><b>How we match.</b> We take the 20 closest companies on June 30 of each year from {s.from} to {s.to}, by what was public that day. We look at companies with $300 million or more of shares in public hands, without banks and property. No match is replaced by another.</p>
            <p><b>The examples.</b> From each year’s 20, the one with the highest score over all {s.compared.length} figures, each company once. A score of 0 is no more alike than any company.</p>
            <p><b>Not independent.</b> The {all.found} cases come from {all.companies} companies, and many share the same years. “Typical” is the middle one. Results leave out dividends and are rounded.</p>
          </div>
        </details>
      </div>
    </>
  );
}
