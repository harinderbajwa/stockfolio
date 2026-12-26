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
const moved = (v: number) => (Math.abs(v) < 0.005 ? "did not move" : `${v < 0 ? "fell" : "rose"} ${Math.abs(v * 100).toFixed(0)}%`);
const money = (m: number) => (m >= 1000 ? `$${(m / 1000).toFixed(m < 9950 ? 1 : 0)} billion` : `$${m.toFixed(0)} million`);
const about = (v: number) => percent(Math.round(v) / 100);
/** The stored band of a move, for an example whose price we cannot read. */
const within = ([low, high]: [number | null, number | null]) => (low === null ? `fell more than ${-high!}%` : high === null ? `rose more than ${low}%` : low >= 0 ? `rose ${low}% to ${high}%` : `fell ${-high}% to ${-low}%`);
const CLOSE = 50; // when the middle score is lower, there is no close match
/** What became of the matches that have no price a year later. */
const GONE = [["bought", "bought since"], ["bankrupt", "bankrupt since"], ["left", "left the market"], ["silent", "stopped reporting"], ["unknown", "too new or not found"]] as const;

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

/** What happened to most of them, in one line. */
function point({ rose, beat, priced }: Similar["all"]) {
  const up = rose * 2 > priced, ahead = beat * 2 > priced;
  return up ? (ahead ? "Most rose, and most beat the S&P 500" : "Most rose, but most trailed the S&P 500") : ahead ? "Most fell, but most beat the S&P 500" : "Most fell, and most trailed the S&P 500";
}

function Cases({ s, sym, name }: { s: Similar; sym: string; name: string }) {
  const { matches, all } = s, behind = (v: number) => { const n = Math.abs(Math.round(v)); return n ? `${n} point${n === 1 ? "" : "s"} ${v < 0 ? "behind" : "ahead"}` : "about the same"; }, [year, setYear] = useState(() => matches.reduce((a, b) => (b.like > a.like ? b : a)).year), m = matches.find((q) => q.year === year)!;
  const lost = all.found - all.priced, gone = GONE.filter(([k]) => all.without[k]), loose = matches.map((q) => q.like).sort((a, b) => a - b)[matches.length >> 1] < CLOSE, most = Math.max(...all.bars);
  return (
    <>
      <div className="pl-saw">
        <h2>Similar past situations</h2>
        <p className="pl-point">{point(all)}</p>
        <p>{all.found} closest cases, one year later.</p>
      </div>
      <div className="pl-all">
        <div className="pl-found" aria-hidden="true"><i style={{ flexGrow: all.priced }} />{gone.map(([k]) => <i key={k} className={k} style={{ flexGrow: all.without[k] }} />)}</div>
        <p className="pl-key"><span><i aria-hidden="true" /><b>{all.priced}</b> with a result</span>{gone.map(([k, t]) => <span key={k}><i className={k} aria-hidden="true" /><b>{all.without[k]}</b> {t}</span>)}</p>
        <dl>
          <div><dt>Middle result</dt><dd>about {about(all.middle)}</dd></div>
          <div><dt>Half were between</dt><dd>{about(all.low)} and {about(all.high)}</dd></div>
          <div><dt>Beat the S&amp;P 500</dt><dd>{all.beat} of {all.priced}</dd></div>
          <div><dt>Middle vs S&amp;P 500</dt><dd>{behind(all.against)}</dd></div>
        </dl>
        <div className="pl-spread" role="img" aria-label={`Of ${all.priced} with a price, ${all.rose} rose and ${all.priced - all.rose} fell over the next year.`}>
          {all.bars.map((n, i) => <span key={i}><b>{n || ""}</b><i className={i < 5 ? "down" : "up"} style={{ height: `${(n / most) * 64}px` }} /></span>)}
        </div>
        <p className="pl-ends" aria-hidden="true"><span>Lost over 80%</span><span>No change</span><span>Gained over 100%</span></p>
      </div>
      <div className="pl-each">
        <h3>{loose ? "No close match" : "Closest matches"}</h3>
        <p>{loose ? `${name} is unusual. ` : ""}100 is identical, 0 is average.</p>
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
          {m.after ? <><p>Over the next year it {moved(m.after.year)}. The S&amp;P 500 {moved(m.after.marketYear)}.</p>
            <p>After three months: {percent(m.after.quarter)}, S&amp;P 500 {percent(m.after.marketQuarter)}.</p></>
            : <><p>{m.band && `Over the next year it ${within(m.band)}. `}The S&amp;P 500 {moved(m.market / 100)}.</p><p>We can’t read its daily prices right now.</p></>}
          {m.nameNow && <p>Now called {shortName(m.nameNow, m.symbol)}.</p>}
          <p className="pl-links"><a href={m.report} target="_blank" rel="noopener noreferrer">Its SEC report from then</a><a href={`#${encodeURIComponent(m.symbol)}`} onClick={() => scrollTo(0, 0)}>Its chart now</a></p>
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
            {lost > 0 && <p><b>{lost} of {all.found} have no price.</b> Most of these companies were bought or failed, often years later. If all of them had done worse than the rest, the middle would be about {about(all.worst)}; if all had done better, about {about(all.best)}.</p>}
            <p><b>Gone within a year: {s.soon} of {all.found}.</b> Bought, bankrupt or off the stock market, from their SEC filings.</p>
            <p><b>How we match.</b> We take June 30 of each year from {s.from} to {s.to} and only what was public that day, for companies with $300 million or more of shares in public hands, without banks and property. The 20 closest by business score and yearly sales count, also when the company is gone. No match is replaced by another.</p>
            <p><b>The examples.</b> From each year’s 20, the one with the highest score, each company once. The score also needs its price from then, so a vanished company can’t be an example.</p>
            <p><b>Not independent.</b> The {all.found} cases come from {all.companies} companies, and many share the same years. Results leave out dividends and are rounded.</p>
          </div>
        </details>
      </div>
    </>
  );
}
