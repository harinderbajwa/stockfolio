"use client";

import { useEffect, useRef } from "react";
import { mountChart } from "./chart-engine";

/** Feature switches the owner controls from the admin area. */
export type ChartFeatures = { compare: boolean; csv_import: boolean; price_levels: boolean };
import "./charts.css";

/** The Stockfolio chart workstation, ported from the original single-page prototype. */
export function ChartApp({ features }: { features: ChartFeatures }) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!root.current) return;
    return mountChart(root.current, features);
  }, [features]);

  return (
    <div className="sf-charts" ref={root}>
      <section className="head">
        <div className="wrap">
          <div className="lead">
            <p className="sub" data-el="subline">Loading…</p>
            <h1 data-el="headline">Loading price history…</h1>
            <details className="regime" data-el="regime" hidden />
          </div>
          <div className="now" data-el="now" />
        </div>
      </section>

      <div className="wrap">
        <div className="bar" role="toolbar" aria-label="Stock and holding time">
          <div className="grp">
            <div className="combo">
              <input data-el="sym" id="sf-sym" type="text" role="combobox" aria-label="Find a stock" aria-autocomplete="list" aria-expanded="false"
                aria-controls="sf-sym-list" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="Company or ticker" />
              <ul data-el="symlist" id="sf-sym-list" role="listbox" aria-label="Matching stocks" hidden />
            </div>
            <button type="button" data-el="star" aria-pressed="false" disabled>☆ Watch</button>
          </div>
          <div className="hold">
            <span className="lab" id="sf-hold">I plan to hold for</span>
            <div className="seg" role="group" aria-labelledby="sf-hold" data-el="roles" />
          </div>
        </div>

        <div className="layout">
          <div className="main">
            <div className="chartarea">
              <div className="chartbar">
                <div className="seg" role="group" aria-label="Chart view" data-el="rungs" />
                <div className="seg" role="group" aria-label="Period shown" data-el="ranges" />
                <button type="button" data-el="tools" aria-expanded="false" aria-controls="sf-tools">Customize</button>
              </div>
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
              <div className="chartbox" data-el="box">
                <div className="legend" data-el="legend" />
                <div className="chart" data-el="chart"><p className="status" data-el="status">Loading chart…</p></div>
              </div>
              <p className="hint" data-el="hint" role="status" />
            </div>
            <div className="below">
              <div className="card facts"><h2>Key numbers</h2><div data-el="facts" /></div>
              <div className="card"><h2>How it has done</h2><div className="rets" data-el="rets" /></div>
              <div className="card trades" data-el="trades" hidden />
              <div className="card" hidden={!features.price_levels}>
                <h2>Your price lines</h2>
                <ul className="levels" data-el="levels" />
                <button type="button" data-el="draw" aria-pressed="false">Add a line</button>
              </div>
            </div>
          </div>
          <aside>
            <div className="card signal"><h2>Trade signal</h2><div className="own" data-el="own" /><div className="ladder" data-el="ladder"><p className="empty">Checking this stock…</p></div><div className="alertctl" data-el="alert" /></div>
            <div className="card health"><h2>Chart health</h2><div className="read" data-el="read"><p className="empty">Reading the chart…</p></div></div>
            <div className="card watch"><h2>Watchlists</h2><div className="wl" data-el="wl"><p className="empty">Loading your watchlists…</p></div></div>
          </aside>
        </div>
      </div>

      <footer>
        <div className="wrap">
          <p>Daily prices from Yahoo Finance (a saved snapshot for the main tickers, fetched on demand for any other US stock or ETF); 1 hour, 15 minute and 5 minute candles are fetched from Yahoo Finance and may be delayed, as are watchlist prices. Prices are split-adjusted, not dividend-adjusted. Signals are technical only and not investment advice.</p>
          <p hidden={!features.csv_import}>
            Import your own data as a CSV with a header row: <code>Date,Open,High,Low,Close,Volume</code> (Yahoo, Stooq and most broker
            exports work; a file with only <code>Date,Close</code> draws as a line).
          </p>
        </div>
      </footer>
    </div>
  );
}
