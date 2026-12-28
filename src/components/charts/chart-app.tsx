"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { HoldPicker, useHoldPlan } from "@/components/hold-picker";
import type { Facts } from "@/components/plans/facts";
import { PlanPage } from "@/components/plans/plan-page";
import type { RoleId } from "@/lib/hold";
import { mountChart } from "./chart-engine";
import { MarketsToday } from "./markets-today";

/** Feature switches the owner controls from the admin area. */
export type ChartFeatures = { compare: boolean; csv_import: boolean; price_levels: boolean };
import "./charts.css";
import "./answer.css";

/** The Stockfolio chart workstation, ported from the original single-page prototype. */
export function ChartApp({ features, user, holdFor, askAi }: { features: ChartFeatures; user: string; holdFor: RoleId | null; /** the Research AI is on */ askAi: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const plan = useHoldPlan(user, holdFor);
  const engine = useRef<ReturnType<typeof mountChart> | null>(null);
  const role = useRef(plan.role);
  // The holding time on screen. It leaves the plan only while they try another one on a stock.
  const [viewing, setViewing] = useState<RoleId>(plan.role);
  // For the page around the chart: the research and the member's plan.
  const [facts, setFacts] = useState<Facts | null>(null), [owned, setOwned] = useState<string[]>([]), marks = useRef<{ price: number; title: string }[]>([]);
  const setMarks = useCallback((m: { price: number; title: string }[]) => { marks.current = m; engine.current?.setMarks(m); }, []);

  useEffect(() => {
    if (!root.current) return;
    // The # in the address is a stock, not a place on the page, so a link to it would keep the old scroll position.
    if (location.hash) window.scrollTo(0, 0);
    const e = (engine.current = mountChart(root.current, features, { plan: role.current, onView: (r: string) => setViewing(r as RoleId), onFacts: setFacts, onOwned: setOwned }));
    e.setMarks(marks.current);
    return () => { engine.current = null; e.dispose(); };
  }, [features]);
  useEffect(() => {
    role.current = plan.role;
    engine.current?.setPlan(plan.role);
  }, [plan.role]);

  const picker = <HoldPicker plan={plan} viewing={viewing} onBack={() => engine.current?.backToPlan()} />;
  return (
    <>
      <MarketsToday />
      <main className="sf-charts sf-new" ref={root}>
        <Layout features={features} picker={picker}><PlanPage askAi={askAi} x={facts} owned={owned} open={(s) => void engine.current?.open(s)} setMarks={setMarks} /></Layout>
      </main>
    </>
  );
}

/* chart-engine.js fills the data-el boxes. */

function Search() {
  return (
    <div className="combo">
      <input data-el="sym" id="sf-sym" type="text" role="combobox" aria-label="Find a stock" aria-autocomplete="list" aria-expanded="false"
        aria-controls="sf-sym-list" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="Company or ticker" />
      <ul data-el="symlist" id="sf-sym-list" role="listbox" aria-label="Matching stocks" hidden />
    </div>
  );
}

function Tools({ features }: { features: ChartFeatures }) {
  return (
    <div className="tools" id="sf-tools" data-el="toolbox" hidden>
      <fieldset>
        <legend>How much to show</legend>
        <div className="seg" data-el="presets" />
      </fieldset>
      <fieldset hidden={!features.compare}>
        <legend>Compare with another stock</legend>
        <div className="combo cmp">
          <input data-el="cmp" type="text" role="combobox" aria-label="Compare with" aria-autocomplete="list" aria-expanded="false"
            aria-controls="sf-cmp-list" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="Company or ticker" />
          <ul data-el="cmplist" id="sf-cmp-list" role="listbox" aria-label="Matching stocks" hidden />
          <button type="button" data-el="cmpx" className="clear" aria-label="Stop comparing" title="Stop comparing" hidden>×</button>
        </div>
      </fieldset>
      <fieldset>
        <legend>Chart style</legend>
        <div className="grp">
          <select data-el="ctype" aria-label="Chart type" defaultValue="candle">
            <option value="line">Simple line</option>
            <option value="candle">Candles</option>
            <option value="ha">Smoothed candles (Heikin-Ashi)</option>
          </select>
          <button type="button" data-el="log" aria-pressed="false" title="Logarithmic scale: equal percentage moves look equally tall">Log scale</button>
        </div>
      </fieldset>
      <fieldset hidden={!features.csv_import}>
        <legend>Your own data</legend>
        <label className="file">Import CSV<input type="file" data-el="csv" accept=".csv,text/csv" /></label>
      </fieldset>
      <fieldset className="wide">
        <legend>Lines and indicators</legend>
        <div className="ind" data-el="ind" />
      </fieldset>
    </div>
  );
}

function ChartBox() {
  return (
    <div className="chartbox" data-el="box">
      <div className="legend" data-el="legend" />
      <div className="chart" data-el="chart"><p className="status" data-el="status">Loading chart…</p></div>
    </div>
  );
}

function Notes({ features }: { features: ChartFeatures }) {
  return (
    <>
      <p>Daily prices from Yahoo Finance; 1 hour, 15 minute and 5 minute candles are fetched from Yahoo Finance and may be delayed, as are the current price and watchlist, pre-market, after-hours and overnight prices. The current price updates every 15 seconds while the market is open. Prices from outside regular hours are only shown, never used in our research. Overnight prices, from 9 PM to 4 AM ET, come without a time and can be hours old. Prices are split-adjusted, not dividend-adjusted. The direction comes from prices only. The company rating comes from the companies’ reports to the SEC. Neither is investment advice.</p>
      <p hidden={!features.csv_import}>
        Import your own data as a CSV with a header row: <code>Date,Open,High,Low,Close,Volume</code> (Yahoo, Stooq and most broker
        exports work; a file with only <code>Date,Close</code> draws as a line).
      </p>
    </>
  );
}

/** Which stock, what it costs, and the holding time. */
function TopLine({ picker }: { picker: ReactNode }) {
  return (
    <div className="topline">
      <Search />
      <div className="mylists">
        <button type="button" data-el="lists" aria-expanded="false" aria-controls="sf-lists">My lists</button>
        <div className="listpanel" id="sf-lists" data-el="listpanel" hidden>
          <section data-el="mine" aria-label="Stocks you own" />
          <h2>Watchlists</h2>
          <section className="wl" data-el="wl" aria-label="Your watchlists"><p className="empty">Loading your watchlists…</p></section>
        </div>
      </div>
      <div className="which">
        <p className="sub" data-el="subline">Loading…</p>
        <details className="regime" data-el="regime" hidden />
      </div>
      <div className="cost">
        <div className="now" data-el="now" />
        <p className="ext" data-el="ext" hidden />
      </div>
      <button type="button" data-el="star" aria-pressed="false" disabled>☆ Watch</button>
      {picker}
    </div>
  );
}

function ChartPanel({ features }: { features: ChartFeatures }) {
  return (
    <section className="panel" data-panel="chart">
      <div className="chartarea">
        <div className="chartbar">
          <div className="seg" role="group" aria-label="Chart view" data-el="rungs" />
          <div className="seg" role="group" aria-label="Period shown" data-el="ranges" />
          <button type="button" data-el="tools" aria-expanded="false" aria-controls="sf-tools">Customize</button>
        </div>
        <Tools features={features} />
        <ChartBox />
        <div className="marks" data-el="signs" hidden />
        <div className="marks steps" data-el="steps" hidden />
        <div className="shape" data-el="shape" hidden />
      </div>
    </section>
  );
}

/** Research and the member's own plan on top, and the chart and every detail in tabs below it. */
function Layout({ features, picker, children }: { features: ChartFeatures; picker: ReactNode; children: ReactNode }) {
  return (
    <div className="wrap planfirst">
      <TopLine picker={picker} />
      {children}
      <div className="tabs" role="tablist" aria-label="More about this stock" data-el="tabs" />
      <p className="hint" data-el="hint" role="status" />

      <ChartPanel features={features} />
      <section className="panel" data-panel="means" hidden><div className="means" data-gate hidden><div data-el="means" /></div></section>
      <section className="panel" data-panel="company" hidden><div className="company" data-gate hidden><div data-el="company" /></div></section>
      <section className="panel" data-panel="bumpy" hidden><div className="risk" data-gate hidden><div className="bumpy" data-el="risk" /></div></section>
      <section className="panel" data-panel="coming" hidden><div className="risk" data-gate hidden><div className="pair" data-el="coming" /></div></section>
      <section className="panel" data-panel="health" hidden><div className="read" data-el="read"><p className="empty">Reading the chart…</p></div></section>
      <section className="panel two" data-panel="numbers" hidden>
        <div><h2>How it has done</h2><div className="rets" data-el="rets" /></div>
        <div>
          <div className="facts"><h2>Key numbers</h2><div data-el="facts" /></div>
          <div className="facts" hidden><h2>Company numbers</h2><div data-el="figures" /></div>
        </div>
      </section>
      <section className="panel" data-panel="yours" hidden>
        <div className="mine">
          <div><h2>Your stock</h2><div className="own" data-el="own" /></div>
          <div hidden={!features.price_levels}>
            <h2>Your price lines</h2>
            <ul className="levels" data-el="levels" />
            <button type="button" data-el="draw" aria-pressed="false">Add a line</button>
          </div>
        </div>
        <div className="decide" data-el="parts" hidden />
        <div className="trades" data-el="trades" hidden />
      </section>

      <footer>
        <details><summary>About these prices and our research</summary><Notes features={features} /></details>
      </footer>
    </div>
  );
}
