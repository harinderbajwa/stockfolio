"use client";

import { useEffect, useRef } from "react";
import { mountChart } from "./chart-engine";
import "./charts.css";

/** The Stockfolio chart workstation, ported from the original single-page prototype. */
export function ChartApp() {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!root.current) return;
    return mountChart(root.current);
  }, []);

  return (
    <div className="sf-charts" ref={root}>
      <section className="head">
        <div className="wrap">
          <span className="tab">Charts</span>
          <h1 data-el="headline">Loading price history…</h1>
          <p className="sub" data-el="subline">Daily candles with trend, volatility and momentum indicators.</p>
          <div className="figs" data-el="figs" />
          <p className="regime" data-el="regime" />
        </div>
      </section>

      <div className="wrap">
        <div className="bar roles" role="toolbar" aria-label="Trading role">
          <span className="lab">I trade as</span>
          <div className="grp" data-el="roles" />
          <span className="sep" />
          <span className="lab">Chart</span>
          <div className="grp" data-el="rungs" />
        </div>
        <div className="bar" role="toolbar" aria-label="Chart controls">
          <div className="grp">
            <div className="combo">
              <input data-el="sym" id="sf-sym" type="text" role="combobox" aria-label="Ticker" aria-autocomplete="list" aria-expanded="false"
                aria-controls="sf-sym-list" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="Ticker or company" />
              <ul data-el="symlist" id="sf-sym-list" role="listbox" aria-label="Matching tickers" hidden />
            </div>
            <button type="button" data-el="star" aria-pressed="false" disabled>☆ Watch</button>
            <div className="combo cmp">
              <input data-el="cmp" type="text" role="combobox" aria-label="Compare with" aria-autocomplete="list" aria-expanded="false"
                aria-controls="sf-cmp-list" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="Compare…" />
              <ul data-el="cmplist" id="sf-cmp-list" role="listbox" aria-label="Matching tickers" hidden />
              <button type="button" data-el="cmpx" className="clear" aria-label="Stop comparing" title="Stop comparing" hidden>×</button>
            </div>
          </div>
          <span className="sep" />
          <div className="grp" data-el="ranges" />
          <span className="sep" />
          <div className="grp">
            <select data-el="ctype" aria-label="Chart type" defaultValue="candle">
              <option value="candle">Candles</option>
              <option value="ha">Heikin-Ashi</option>
              <option value="line">Line</option>
            </select>
            <button type="button" data-el="log" aria-pressed="false">Log</button>
            <button type="button" data-el="draw" aria-pressed="false" title="Click the price chart to add a horizontal level">Add level</button>
          </div>
          <span className="sep" />
          <label className="file">Import CSV<input type="file" data-el="csv" accept=".csv,text/csv" /></label>
        </div>

        <div className="layout">
          <div>
            <div className="chartbox" data-el="box">
              <div className="legend" data-el="legend" />
              <div className="chart" data-el="chart"><p className="status" data-el="status">Loading chart…</p></div>
            </div>
            <p className="hint" data-el="hint" />
          </div>
          <aside>
            <div className="card"><h2>Watchlists</h2><div className="wl" data-el="wl"><p className="empty">Loading your watchlists…</p></div></div>
            <div className="card"><h2>Trade signal</h2><div className="ladder" data-el="ladder"><p className="empty">Reading the time frames…</p></div><div className="alertctl" data-el="alert" /></div>
            <div className="card"><h2>Chart read (daily)</h2><div className="read" data-el="read"><p className="empty">Reading the chart…</p></div></div>
            <div className="card"><h2>Indicators</h2><div className="ind" data-el="ind" /></div>
            <div className="card"><h2>Signals</h2><ul className="sig" data-el="sig" /></div>
            <div className="card"><h2>Returns</h2><div className="rets" data-el="rets" /></div>
            <div className="card"><h2>Price levels</h2><ul className="levels" data-el="levels" /></div>
          </aside>
        </div>
      </div>

      <footer>
        <div className="wrap">
          <p>Daily prices from Yahoo Finance (a saved snapshot for the main tickers, fetched on demand for any other US stock or ETF); 1 hour, 15 minute and 5 minute candles are fetched from Yahoo Finance and may be delayed, as are watchlist prices. Prices are split-adjusted, not dividend-adjusted. Signals are technical only and not investment advice.</p>
          <p>
            Import your own data as a CSV with a header row: <code>Date,Open,High,Low,Close,Volume</code> (Yahoo, Stooq and most broker
            exports work; a file with only <code>Date,Close</code> draws as a line).
          </p>
        </div>
      </footer>
    </div>
  );
}
