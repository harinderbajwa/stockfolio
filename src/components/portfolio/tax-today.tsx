"use client";

import { useState } from "react";
import type { TaxDates } from "@/lib/tax-dates.mjs";
import { ifSold, onSales, RATES, ratesOf, type Status } from "@/lib/tax-estimate.mjs";
import { usd } from "./portfolio";
import styles from "./tax.module.css";

// "If you sold today": what is left of the stocks in their report after federal tax, today and once every share has been
// held for over a year. The two answers and the stocks picked stay in this browser tab and are never saved or sent.

const FILES: [Status, string][] = [["single", "Single"], ["joint", "Married, filing together"], ["head", "Head of household"], ["separate", "Married, filing apart"]];
const PAY = [25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000].map((k) => k * 1000);
/** A smaller difference, in dollars, is not worth a line. */
const SMALL = 25;
/** An estimate, so in round figures. */
const about = (v: number) => usd(Number(Math.abs(v).toPrecision(3)), 0);
const signed = (v: number) => (Math.abs(v) < 1 ? "$0" : `${v < 0 ? "−" : ""}${about(v)}`);
const names = (all: string[]) => (all.length > 8 ? `${all.slice(0, 8).join(", ")} and ${all.length - 8} more` : all.join(", "));

export type Answers = { status: Status | ""; income: number; without: string[] };
/** Kept while they look at other tabs, until the page is loaded again. */
let kept: Answers = { status: "", income: 0, without: [] };

export function useAnswers() {
  const [picked, setPicked] = useState(kept);
  return [picked, (change: Partial<Answers>) => { kept = { ...picked, ...change }; setPicked(kept); }] as const;
}
type Choose = ReturnType<typeof useAnswers>[1];

/** How they file and about what they earn. */
export function Asks({ status, income, pick }: Pick<Answers, "status" | "income"> & { pick: Choose }) {
  return (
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
  );
}

/** The last box beside a year's gains and losses: what they do to that year's tax. Only for years we have the rates of. */
export function SalesTax({ year, now, sales, status, income }: { year: string; now: boolean; sales: { short: number; long: number }; status: Status | ""; income: number }) {
  if (!(year in RATES)) return null;
  const x = status && income ? onSales({ year, status, income, ...sales }) : null;
  return (
    <div className={styles.key}>
      <dt>{now ? "Tax if you sell nothing more" : "Tax on these sales"}</dt>
      <dd>{x ? signed(x.sales) : "?"}</dd>
      <dd>{!x ? "Answer the two questions above" : x.sales <= -1 ? `taken off the ${about(x.pay)} on your income` : `on top of about ${about(x.pay)} on your income`}</dd>
    </div>
  );
}

export function TaxToday({ tax, price, today, day, picked, pick }: { tax: TaxDates; price: (s: string) => number | null; today: string; day: (d: string) => string; picked: Answers; pick: Choose }) {
  const { status, income } = picked, all = [...new Set(tax.lots.map((l) => l.s))].sort(), stocks = all.filter((s) => price(s) != null), unknown = all.filter((s) => price(s) == null);
  if (!all.length) return null;
  const without = new Set(picked.without), lots = tax.lots.filter((l) => !without.has(l.s)), y = tax.years[today.slice(0, 4)] ?? { short: 0, long: 0 }, ready = status !== "" && income > 0, { sales, pay } = onSales({ year: today.slice(0, 4), status: status || "single", income, short: y.short, long: y.long });
  const x = ifSold(lots, tax.recent, price, { today, status: status || "single", income, short: y.short, long: y.long });
  const total = sales + x.tax, totalLong = sales + x.taxLong, saves = x.tax - x.taxLong, most = Math.max(total, totalLong, 1), some = stocks.some((s) => !without.has(s));
  const gain = (s: string) => tax.lots.reduce((t, l) => (l.s === s ? t + l.shares * (price(s)! - l.paid) : t), 0);
  const bar = (v: number) => ({ width: `${(Math.max(0, v) / most) * 100}%` });

  return (
    <section aria-labelledby="tax-today" className={styles.today}>
      <h2 id="tax-today">If you sold {stocks.some((s) => without.has(s)) ? "these" : "everything"} today</h2>
      {!stocks.length ? <p className={styles.under}>Loading prices…</p> : !ready ? <p className={styles.under}>Worth {usd(x.worth, 0)} today. Answer the two questions above to see what the sale would do to your tax.</p> : !some ? <p className={styles.under}>Pick at least one stock.</p> : (
        <div className={styles.after} aria-live="polite">
          <div>
            <span>You’d get about</span>
            <b className={styles.left}>{about(x.worth)}</b>
            {x.tax >= 1 && <span>About <b>{about(x.worth - x.tax)}</b> of it is yours after federal tax.</span>}
            {x.tax <= -1 && <span>From the sale. The lower tax is not cash: it shows on your tax return.</span>}
          </div>
          <div>
            <span>Estimated {today.slice(0, 4)} federal tax on your stock sales</span>
            <b className={styles.change}>{signed(total)}</b>
            <p>{Math.abs(x.tax) < 1 ? "The same as if you sell nothing more." : <><b>About {about(x.tax)} {x.tax > 0 ? "higher" : "lower"}</b> than the {signed(sales)} if you sell nothing more.</>} {total <= -1 ? `It comes off the ${about(pay)} on your income: about ${about(pay + total)} in all.` : `With the ${about(pay)} on your income, about ${about(pay + total)} in all.`}</p>
            {x.tax <= -1 && <p>{y.short + y.long > 0 ? "The losses here cancel gains you already took this year." : "A loss takes a little off the tax on your other income."} This holds only if none of these is bought again within 30 days, in any account.</p>}
            {x.all && saves >= SMALL && x.tax >= 1 ? (
              <dl className={styles.pair}>
                <div><dt>Sold today</dt><dd><i aria-hidden="true" style={bar(total)} /><b>{signed(total)}</b></dd></div>
                <div><dt>All held over a year</dt><dd><i aria-hidden="true" style={bar(totalLong)} /><b>{signed(totalLong)}</b></dd></div>
              </dl>
            ) : <p>{x.all ? saves >= SMALL ? "" : "Holding them for over a year would hardly change this, at today’s prices." : "All of these have passed one year."}</p>}
            {x.all && saves >= SMALL && <p>{x.tax >= 1 ? `About ${about(saves)} apart` : `Held for over a year, it would be about ${about(saves)} lower still`}, at the same price. The last share passes one year on {day(x.all)}. The price can move by more than that before then.</p>}
            {x.over >= 1 && <p>About {about(x.over)} of losses would be left for later years.</p>}
            {x.blocked >= 1 && <p>Not counted: {about(x.blocked)} of losses, blocked by a purchase in your IRA.</p>}
          </div>
        </div>
      )}
      {stocks.length > 1 && <details className={styles.pick}>
        <summary>Pick the stocks <small>{stocks.filter((s) => !without.has(s)).length} of {stocks.length}</small></summary>
        <div>
          {stocks.map((s) => { const g = gain(s); return <button key={s} type="button" className={g < 0 ? styles.loss : styles.gain} aria-pressed={!without.has(s)} onClick={() => pick({ without: without.has(s) ? picked.without.filter((o) => o !== s) : [...picked.without, s] })}><b>{s}</b> <span>{g < 0 ? "−" : "+"}{usd(Math.abs(g), 0)}</span></button>; })}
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
