"use client";

import { useState } from "react";
import type { TaxDates } from "@/lib/tax-dates.mjs";
import { ifSold, ratesOf, type Status } from "@/lib/tax-estimate.mjs";
import { usd } from "./portfolio";
import styles from "./tax.module.css";

// "If you sold today": what is left of the stocks in their report after federal tax, today and once every share has been
// held for over a year. The two answers and the stocks picked stay in this browser tab and are never saved or sent.

const FILES: [Status, string][] = [["single", "Single"], ["joint", "Married, filing together"], ["head", "Head of household"], ["separate", "Married, filing apart"]];
const PAY = [25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000].map((k) => k * 1000);
/** An estimate, so in round figures. */
const about = (v: number) => usd(Number(Math.abs(v).toPrecision(3)), 0);
const names = (all: string[]) => (all.length > 8 ? `${all.slice(0, 8).join(", ")} and ${all.length - 8} more` : all.join(", "));

/** Kept while they look at other tabs, until the page is loaded again. */
let kept: { status: Status | ""; income: number; without: string[] } = { status: "", income: 0, without: [] };

export function TaxToday({ tax, price, today, day }: { tax: TaxDates; price: (s: string) => number | null; today: string; day: (d: string) => string }) {
  const [picked, setPicked] = useState(kept);
  const pick = (change: Partial<typeof kept>) => { kept = { ...picked, ...change }; setPicked(kept); };
  const { status, income } = picked, all = [...new Set(tax.lots.map((l) => l.s))].sort(), stocks = all.filter((s) => price(s) != null), unknown = all.filter((s) => price(s) == null);
  if (!all.length) return null;
  const without = new Set(picked.without), lots = tax.lots.filter((l) => !without.has(l.s)), y = tax.years[today.slice(0, 4)] ?? { short: 0, long: 0 }, ready = status !== "" && income > 0;
  const x = ifSold(lots, tax.recent, price, { today, status: status || "single", income, short: y.short, long: y.long });
  const saves = x.tax - x.taxLong, most = Math.max(x.tax, x.taxLong), some = stocks.some((s) => !without.has(s));
  const gain = (s: string) => tax.lots.reduce((t, l) => (l.s === s ? t + l.shares * (price(s)! - l.paid) : t), 0);
  const bar = (v: number) => ({ width: `${(Math.max(0, v) / most) * 100}%` });

  return (
    <section aria-labelledby="tax-today" className={styles.today}>
      <h2 id="tax-today">If you sold {stocks.some((s) => without.has(s)) ? "these" : "everything"} today</h2>
      <div className={styles.asks}>
        <select aria-label="How you file your taxes" value={status} onChange={(e) => pick({ status: e.target.value as Status })}>
          <option value="" disabled>How do you file?</option>
          {FILES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <select aria-label="What your household earns in a year" value={income || ""} onChange={(e) => pick({ income: Number(e.target.value) })}>
          <option value="" disabled>Income in a year?</option>
          {PAY.map((n, i) => <option key={n} value={n}>{i === PAY.length - 1 ? "$1 million or more" : `About ${usd(n, 0)}`}</option>)}
        </select>
        <small>Not saved, and never leaves your browser.</small>
      </div>
      {!stocks.length ? <p className={styles.under}>Loading prices…</p> : !ready ? <p className={styles.under}>Worth {usd(x.worth, 0)} today. Two answers show about what the sale would do to your tax.</p> : !some ? <p className={styles.under}>Pick at least one stock.</p> : (
        <div className={styles.after} aria-live="polite">
          <div>
            <span>You’d get about</span>
            <b className={styles.left}>{about(x.worth)}</b>
            {x.tax >= 1 && <span>About <b>{about(x.worth - x.tax)}</b> of it is yours after federal tax.</span>}
            {x.tax <= -1 && <span>From the sale. The lower tax is not cash: it shows on your tax return.</span>}
          </div>
          <div>
            <span>Your {today.slice(0, 4)} federal tax</span>
            <b className={styles.change}>{Math.abs(x.tax) < 1 ? "No change" : `About ${about(x.tax)} ${x.tax > 0 ? "higher" : "lower"}`}</b>
            {x.tax <= -1 && <p>{y.short + y.long > 0 ? "The losses here cancel gains you already took this year." : "A loss takes a little off the tax on your other income."} This holds only if none of these is bought again within 30 days, in any account.</p>}
            {x.all && saves >= 1 && x.tax >= 1 ? (
              <dl className={styles.pair}>
                <div><dt>Sold today</dt><dd><i aria-hidden="true" style={bar(x.tax)} /><b>{about(x.tax)}</b></dd></div>
                <div><dt>All held over a year</dt><dd><i aria-hidden="true" style={bar(x.taxLong)} /><b>{x.taxLong < 0 ? "−" : ""}{about(x.taxLong)}</b></dd></div>
              </dl>
            ) : <p>{x.all ? saves >= 1 ? "" : "Holding them for over a year would not change this, at today’s prices." : "All of these have passed one year."}</p>}
            {x.all && saves >= 1 && <p>{x.tax >= 1 ? `About ${about(saves)} apart` : `Held for over a year, it would be about ${about(saves)} lower still`}, at the same price. The last share passes one year on {day(x.all)}. The price can move by more than that before then.</p>}
            {x.over >= 1 && <p>About {about(x.over)} of losses would be left for later years.</p>}
            {x.blocked >= 1 && <p>Not counted: {about(x.blocked)} of losses, blocked by a purchase in your IRA.</p>}
          </div>
        </div>
      )}
      {stocks.length > 1 && <details className={styles.pick}>
        <summary>Pick the stocks <small>{stocks.filter((s) => !without.has(s)).length} of {stocks.length}</small></summary>
        <div>
          {stocks.map((s) => { const g = gain(s); return <button key={s} type="button" aria-pressed={!without.has(s)} onClick={() => pick({ without: without.has(s) ? picked.without.filter((o) => o !== s) : [...picked.without, s] })}><b>{s}</b> <span>{g < 0 ? "−" : "+"}{usd(Math.abs(g), 0)}</span></button>; })}
          <button type="button" className="link" onClick={() => pick({ without: some ? stocks : [] })}>{some ? "None" : "All"}</button>
        </div>
      </details>}
      <details className={styles.fine}>
        <summary>What this estimate leaves out</summary>
        <p>State tax, dividends, other gains and losses, credits, and losses carried over from earlier years. Gold and silver funds can be taxed at a higher rate. Shares in an IRA are not in it.</p>
        <p>We use the IRS rates for {ratesOf(today.slice(0, 4))} and the standard deduction, and count what you already sold this year. Not tax advice.</p>
        {unknown.length > 0 && <p><b>No price yet:</b> {names(unknown)}.</p>}
      </details>
    </section>
  );
}
