"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { HoldPicker, useHoldPlan } from "@/components/hold-picker";
import { NotAdvice } from "@/components/not-advice";
import type { Facts } from "@/components/plans/facts";
import { PlanPage } from "@/components/plans/plan-page";
import type { RoleId } from "@/lib/hold";
import { mountChart } from "./chart-engine";
import { MarketsToday } from "./markets-today";

/** Feature switches the owner controls from the admin area. */
export type ChartFeatures = { compare: boolean; csv_import: boolean; price_levels: boolean; /** the answer on top and tabs below it, instead of everything on one page */ new_layout: boolean; /** members write their own plans: research and their plan on top, and nothing that says what to do */ member_plans: boolean };
import "./charts.css";
import "./answer.css";

/** The Stockfolio chart workstation, ported from the original single-page prototype. */
export function ChartApp({ features, user, holdFor }: { features: ChartFeatures; user: string; holdFor: RoleId | null }) {
  const root = useRef<HTMLDivElement>(null);
  const plan = useHoldPlan(user, holdFor);
  const engine = useRef<ReturnType<typeof mountChart> | null>(null);
  const role = useRef(plan.role);
  // The holding time on screen. It leaves the plan only while they try another one on a stock.
  const [viewing, setViewing] = useState<RoleId>(plan.role);
  // For the page around the chart where members write their own plans.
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

  const wide = features.member_plans || features.new_layout;
  const picker = <HoldPicker plan={plan} viewing={viewing} onBack={() => engine.current?.backToPlan()} />;
  return (
    <>
      <MarketsToday wide={wide} />
      <main className={`sf-charts ${wide ? "sf-new" : ""}`} ref={root}>
        {features.member_plans ? <PlanFirst features={features} picker={picker}><PlanPage x={facts} owned={owned} open={(s) => void engine.current?.open(s)} setMarks={setMarks} /></PlanFirst>
          : features.new_layout ? <AnswerOnTop features={features} picker={picker} /> : <OnePage features={features} picker={picker} />}
      </main>
    </>
  );
}

type Layout = { features: ChartFeatures; picker: ReactNode };

/* Both layouts hold the same data-el boxes, which chart-engine.js fills. */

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
      <p>Daily prices from Yahoo Finance; 1 hour, 15 minute and 5 minute candles are fetched from Yahoo Finance and may be delayed, as are the current price and watchlist, pre-market and after-hours prices. The current price updates every 15 seconds while the market is open. Pre-market and after-hours prices are only shown, never used in our {features.member_plans ? "research" : "signals"}. Prices are split-adjusted, not dividend-adjusted. {features.member_plans ? "The direction comes from prices only." : "Signals are technical only."} The company rating comes from the companies’ reports to the SEC. Neither is investment advice.</p>
      <p hidden={!features.csv_import}>
        Import your own data as a CSV with a header row: <code>Date,Open,High,Low,Close,Volume</code> (Yahoo, Stooq and most broker
        exports work; a file with only <code>Date,Close</code> draws as a line).
      </p>
    </>
  );
}

/** Everything on one page: the signal beside the chart, the rest below. */
function OnePage({ features, picker }: Layout) {
  return (
    <>
      <section className="head">
        <div className="wrap">
          <div className="lead">
            <p className="sub" data-el="subline">Loading…</p>
            <h1 data-el="headline">Loading price history…</h1>
            <p className="sub" data-el="longer" hidden />
            <details className="regime" data-el="regime" hidden />
          </div>
          <div>
            <div className="now" data-el="now" />
            <p className="ext" data-el="ext" hidden />
          </div>
        </div>
      </section>

      <div className="wrap">
        <div className="bar" role="toolbar" aria-label="Stock and holding time">
          <div className="grp">
            <Search />
            <button type="button" data-el="star" aria-pressed="false" disabled>☆ Watch</button>
          </div>
          {picker}
        </div>
        <section className="wl" data-el="wl" aria-label="Your watchlists"><p className="empty">Loading your watchlists…</p></section>

        {/* The company comes first for someone who holds for six months or more, and below the signal otherwise. */}
        <section className="sec company first" data-part="Company rating" hidden><h2>Company rating</h2><div data-el="company-first" /></section>

        {/* The signal and the chart side by side. The chart is as tall as the signal, up to the height of the
            window, and stays in view while a longer signal is read. Everything else follows at full width. */}
        <div className="layout" data-part="Signal and chart">
          <div className="main">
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
              <p className="hint" data-el="hint" role="status" />
            </div>
          </div>
          <div className="card signal">
            <h2>Trade signal</h2>
            <div className="own" data-el="own" />
            <div className="ladder" data-el="ladder"><p className="empty">Checking this stock…</p></div>
            <NotAdvice />
            <p className="companyline" data-el="company-line" hidden />
            <div className="alertctl" data-el="alert" />
          </div>
          <div className="next">
            <div className="decide" data-el="decide" data-part="Help me decide" hidden />
            <div className="decide" data-el="parts" data-part="Buy in parts" hidden />
          </div>
        </div>

        <section className="sec means" data-part="What it means" hidden><h2>What this means for you</h2><div data-el="means" /></section>
        <section className="sec company" data-part="Company rating" hidden><h2>Company rating</h2><div data-el="company" /></section>
        <section className="sec risk" data-part="How bumpy" hidden><h2>How bumpy is it?</h2><div className="bumpy" data-el="risk" /></section>
        <section className="sec risk" data-part="Coming up" hidden><h2>Coming up</h2><div className="pair" data-el="coming" /></section>
        <section className="sec health" data-part="Chart health"><h2>Chart health</h2><div className="read" data-el="read"><p className="empty">Reading the chart…</p></div></section>
        <section className="sec facts" data-part="Key numbers"><h2>Key numbers</h2><div data-el="facts" /></section>
        <section className="sec facts" data-part="Company numbers" hidden><h2>Company numbers</h2><div data-el="figures" /></section>
        <section className="sec" data-part="How it has done"><h2>How it has done</h2><div className="rets" data-el="rets" /></section>
        <section className="sec trades" data-part="Your trades" data-el="trades" hidden />
        <section className="sec" data-part="Your price lines" hidden={!features.price_levels}>
          <h2>Your price lines</h2>
          <div>
            <ul className="levels" data-el="levels" />
            <button type="button" data-el="draw" aria-pressed="false">Add a line</button>
          </div>
        </section>
      </div>

      <footer>
        <div className="wrap">
          <Notes features={features} />
        </div>
      </footer>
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

/** The tabs about the company and the price that say nothing about what to do. */
function ResearchPanels() {
  return (
    <>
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
    </>
  );
}

/** Research and the member's own plan on top, and the chart and every detail in tabs below it. */
function PlanFirst({ features, picker, children }: Layout & { children: ReactNode }) {
  return (
    <div className="wrap planfirst">
      <TopLine picker={picker} />
      {children}
      <div className="tabs" role="tablist" aria-label="More about this stock" data-el="tabs" />
      <p className="hint" data-el="hint" role="status" />

      <ChartPanel features={features} />
      <section className="panel" data-panel="means" hidden><div className="means" data-gate hidden><div data-el="means" /></div></section>
      <ResearchPanels />
      <section className="panel" data-panel="yours" hidden>
        <div className="mine">
          <div><h2>Your shares</h2><div className="own" data-el="own" /></div>
          <div hidden={!features.price_levels}>
            <h2>Your price lines</h2>
            <ul className="levels" data-el="levels" />
            <button type="button" data-el="draw" aria-pressed="false">Add a line</button>
          </div>
        </div>
        <div className="decide" data-el="parts" hidden />
        <div className="trades" data-el="trades" hidden />
      </section>

      {/* The engine fills these for the version with signals. Here they stay empty. */}
      <div hidden>{["answer", "ladder", "decide", "alert"].map((el) => <div key={el} data-el={el} />)}</div>

      <footer>
        <details><summary>About these prices and our research</summary><Notes features={features} /></details>
      </footer>
    </div>
  );
}

/** The answer on top, in color, and one thing at a time below it, in tabs that each show their own answer. */
function AnswerOnTop({ features, picker }: Layout) {
  return (
    <div className="wrap">
      <TopLine picker={picker} />

      <section className="answer" data-el="answer" aria-label="What to do"><div className="what"><h1>Loading price history…</h1></div></section>
      <NotAdvice />
      <div className="tabs" role="tablist" aria-label="About this stock" data-el="tabs" />
      <p className="hint" data-el="hint" role="status" />

      <ChartPanel features={features} />
      <section className="panel" data-panel="means" hidden><div className="means" data-gate hidden><div data-el="means" /></div></section>
      <section className="panel" data-panel="decide" hidden><div className="decide" data-el="decide" data-gate hidden /></section>
      <section className="panel" data-panel="why" hidden><div className="ladder" data-el="ladder"><p className="empty">Checking this stock…</p></div></section>
      <ResearchPanels />
      <section className="panel" data-panel="yours" hidden>
        <div className="mine">
          <div><h2>Your shares</h2><div className="own" data-el="own" /></div>
          <div><h2>Email alerts</h2><div className="alertctl" data-el="alert" /></div>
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
        <details><summary>About these prices and signals</summary><Notes features={features} /></details>
      </footer>
    </div>
  );
}
