"use client";

import { useEffect, useRef, useState } from "react";
import { SIMILAR_TEST } from "@/lib/chart-rules/similar";
import { shortName } from "@/lib/chart-rules/points";
import type { Look, Match, Similar } from "@/lib/similar";
import type { Facts } from "./facts";

// One past case from each year: a company that looked like this one does today, and what its price did next.
// It loads when it comes near the screen, because the prices of 14 stocks are read for it.

const kept = new Map<string, Similar | null>();
const percent = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v * 100).toFixed(0)}%`;
const moved = (v: number) => (Math.abs(v) < 0.005 ? "did not move" : `${v < 0 ? "fell" : "rose"} ${Math.abs(v * 100).toFixed(0)}%`);
const money = (m: number) => (m >= 1000 ? `$${(m / 1000).toFixed(m < 9950 ? 1 : 0)} billion` : `$${m.toFixed(0)} million`);
const FEW = 3; // with fewer figures alike, the bar is pale
const TALLEST = 1; // a rise of 100% fills the space above the line

/** Each figure the way it is shown, for then and now. */
const SAY: Record<keyof Look, { name: string; /** left out on a phone */ more: string; text: (l: Look) => string }> = {
  business: { name: "Business score", more: ", from 0 to 100", text: (l) => (l.business === null ? "unknown" : l.business.toFixed(0)) },
  size: { name: "Yearly sales", more: ", not compared", text: (l) => (l.size === null ? "unknown" : money(l.size)) },
  tag: { name: "Price tag", more: ", next to similar companies", text: (l) => (l.tag === null ? "unknown" : l.tag >= 7 ? "cheaper" : l.tag <= 2 ? "more expensive" : "about average") },
  past: { name: "Past year vs S&P 500", more: "", text: (l) => percent(l.past) },
  quarter: { name: "3 months vs S&P 500", more: "", text: (l) => percent(l.quarter) },
  swing: { name: "Usual day", more: ", up or down", text: (l) => `${(l.swing * 100).toFixed(1)}%` },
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

function Cases({ s, sym, name }: { s: Similar; sym: string; name: string }) {
  const { matches, nearby } = s, [year, setYear] = useState(() => matches.reduce((a, b) => (b.alike.length >= a.alike.length ? b : a)).year), m = matches.find((q) => q.year === year)!;
  const rose = matches.filter((q) => q.after.year > 0).length, beat = matches.filter((q) => q.after.year > q.after.marketYear).length;
  const gone = ([["bought", "bought"], ["bankrupt", "bankrupt"], ["left", "off the stock market"], ["silent", "no longer reporting"]] as const).filter(([k]) => nearby[k]).map(([k, t]) => `${nearby[k]} ${t}`);
  return (
    <>
      <div className="pl-saw">
        <h2>Similar past situations</h2>
        <p>The company most like {name} now, in each past year.</p>
        <p><b>{rose} of {matches.length}</b> rose the next year, <b>{beat}</b> beat the S&amp;P 500. Not a forecast.</p>
        {matches.filter((q) => q.alike.length < FEW).length > matches.length / 2 && <p>Few are really alike, because {name} is unusual right now.</p>}
        <p className="pl-key"><span><i className="bar" aria-hidden="true" />The stock</span><span><i className="tick" aria-hidden="true" />S&amp;P 500</span>{matches.some((q) => q.alike.length < FEW) && <span><i className="bar pale" aria-hidden="true" />Less alike</span>}</p>
      </div>
      <div className="pl-years" role="group" aria-label="One case for each year">
        {matches.map((q) => <Column key={q.year} m={q} on={q.year === year} pick={() => setYear(q.year)} />)}
      </div>
      <div className="pl-case">
        <div role="status">
          <h3>{shortName(m.name, m.symbol)}, June 30, {m.year}</h3>
          <p>Over the next year it {moved(m.after.year)}. The S&amp;P 500 {moved(m.after.marketYear)}.</p>
          <p>After three months: {percent(m.after.quarter)}, S&amp;P 500 {percent(m.after.marketQuarter)}.</p>
          {m.nameNow && <p>Now called {shortName(m.nameNow, m.symbol)}.</p>}
          <p className="pl-links"><a href={m.report} target="_blank" rel="noopener noreferrer">Its SEC report from then</a><a href={`#${encodeURIComponent(m.symbol)}`} onClick={() => scrollTo(0, 0)}>Its chart now</a></p>
        </div>
        <table>
          <thead><tr><th scope="col">{m.alike.length} of {s.compared.length} alike</th><th scope="col">{m.symbol} then</th><th scope="col">{sym} now</th></tr></thead>
          <tbody>
            {s.compared.map((id) => { const say = SAY[id as keyof Look], same = m.alike.includes(id);
              return <tr key={id} className={same ? undefined : "apart"}><th scope="row"><i aria-hidden="true" />{say.name}<span className="pl-more">{say.more}</span><span className="sr-only">{same ? ", alike" : ", different"}</span></th><td>{say.text(m.look)}</td><td>{say.text(s.now)}</td></tr>; })}
            <tr className="extra"><th scope="row">{SAY.size.name}<span className="pl-more">{SAY.size.more}</span></th><td>{SAY.size.text(m.look)}</td><td>{SAY.size.text(s.now)}</td></tr>
          </tbody>
        </table>
        <details>
          <summary>About this comparison</summary>
          <div>
            <p><b>Not for what comes next.</b> We tried this on {SIMILAR_TEST.cases.toLocaleString("en-US")} past cases. How the matches did said nothing about how the stock itself did against the S&amp;P 500 a year later.</p>
            <p><b>Some companies can’t be in the picture.</b> We have no prices for most companies that were bought or failed. Of the {nearby.count} cases closest in business and sales, with or without a price, this many were gone a year later: {gone.length ? gone.join(", ") : "none"}.</p>
            <p><b>How we match.</b> We look at June 30 of each year. We compare {s.compared.length} things, the business counting double, and use only what was public on that day. Each company appears once. Price moves leave out dividends.</p>
          </div>
        </details>
      </div>
    </>
  );
}

function Column({ m, on, pick }: { m: Match; on: boolean; pick: () => void }) {
  const at = (v: number) => 50 - Math.max(-1, Math.min(1, v / TALLEST)) * 50, a = at(m.after.year), up = m.after.year >= 0;
  return (
    <button type="button" aria-pressed={on} onClick={pick} aria-label={`${m.year}, ${shortName(m.name, m.symbol)}: ${moved(m.after.year)} over the next year`}>
      <b>{percent(m.after.year)}</b>
      <span aria-hidden="true"><i className={`${up ? "up" : "down"}${m.alike.length < FEW ? " pale" : ""}`} style={{ top: `${Math.min(50, a)}%`, height: `${Math.max(1.5, Math.abs(50 - a))}%` }} /><i className="tick" style={{ top: `${at(m.after.marketYear)}%` }} /></span>
      <small className="pl-who">{m.symbol}</small>
      <small><span>20</span>{String(m.year).slice(2)}</small>
    </button>
  );
}
