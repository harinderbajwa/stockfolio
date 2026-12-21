"use client";

import { useEffect, useRef } from "react";
import { mountChart } from "./chart-engine";

/** Feature switches the owner controls from the admin area. */
export type ChartFeatures = { compare: boolean; csv_import: boolean; price_levels: boolean; signals: boolean };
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
          <span className="tab">Charts</span>
          <h1 data-el="headline">Loading price history…</h1>
          <p className="sub" data-el="subline">Daily candles with trend, volatility and momentum indicators.</p>
          <div className="figs" data-el="figs" />
        </div>
      </section>

      <div className="wrap">
        <div className="bar" role="toolbar" aria-label="Chart controls">
          <div className="grp">
            <select data-el="sym" aria-label="Ticker" />
            <select data-el="cmp" aria-label="Compare with" hidden={!features.compare}><option value="">Compare…</option></select>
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
            <button type="button" data-el="draw" aria-pressed="false" hidden={!features.price_levels} title="Click the price chart to add a horizontal level">Add level</button>
          </div>
          <span className="sep" hidden={!features.csv_import} />
          <label className="file" hidden={!features.csv_import}>Import CSV<input type="file" data-el="csv" accept=".csv,text/csv" /></label>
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
            <div className="card"><h2>Chart read</h2><div className="read" data-el="read"><p className="empty">Reading the chart…</p></div></div>
            <div className="card"><h2>Indicators</h2><div className="ind" data-el="ind" /></div>
            <div className="card" hidden={!features.signals}><h2>Signals</h2><ul className="sig" data-el="sig" /></div>
            <div className="card"><h2>Returns</h2><div className="rets" data-el="rets" /></div>
            <div className="card" hidden={!features.price_levels}><h2>Price levels</h2><ul className="levels" data-el="levels" /></div>
          </aside>
        </div>
      </div>

      <footer>
        <div className="wrap">
          <p>Daily prices from Yahoo Finance, a saved snapshot. Prices are split-adjusted, not dividend-adjusted. Not investment advice.</p>
          <p hidden={!features.csv_import}>
            Import your own data as a CSV with a header row: <code>Date,Open,High,Low,Close,Volume</code> (Yahoo, Stooq and most broker
            exports work; a file with only <code>Date,Close</code> draws as a line).
          </p>
        </div>
      </footer>
    </div>
  );
}
