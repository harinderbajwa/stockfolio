"use client";

import { useState } from "react";
import type { TaxDates } from "@/lib/tax-dates.mjs";
import { ifSold, onSales, RATES, ratesOf, type Status } from "@/lib/tax-estimate.mjs";
import { usd } from "./portfolio";
import styles from "./tax.module.css";

// "What if you sold some today?": they pick stocks from their report and see their federal tax before and after. Nothing is
// picked for them. The two answers and the stocks picked stay in this browser tab and are never saved or sent.

const FILES: [Status, string][] = [["single", "Single"], ["joint", "Married, filing together"], ["head", "Head of household"], ["separate", "Married, filing apart"]];
const PAY = [25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000].map((k) => k * 1000);
/** A smaller difference, in dollars, is not worth a line. */
const SMALL = 25;
/** An estimate, so in round figures. */
const about = (v: number) => usd(Number(Math.abs(v).toPrecision(3)), 0);
/** To the nearest ten, so that the figures on the page add up. */
const tens = (v: number) => Math.round(v / 10) * 10;
const signed = (v: number) => `${tens(v) < 0 ? "−" : ""}${usd(Math.abs(tens(v)), 0)}`;
const names = (all: string[]) => (all.length > 8 ? `${all.slice(0, 8).join(", ")} and ${all.length - 8} more` : all.join(", "));

export type Answers = { status: Status | ""; income: number; selling: string[] };
/** Kept while they look at other tabs, until the page is loaded again. */
let kept: Answers = { status: "", income: 0, selling: [] };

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
      <dd>{!x ? "Answer the two questions above" : x.sales <= -1 ? `taken off your income tax of about ${signed(x.pay)}` : `on top of about ${signed(x.pay)} of income tax`}</dd>
    </div>
  );
}

export function TaxToday({ tax, price, today, day, picked, pick }: { tax: TaxDates; price: (s: string) => number | null; today: string; day: (d: string) => string; picked: Answers; pick: Choose }) {
  const { status, income } = picked, all = [...new Set(tax.lots.map((l) => l.s))].sort(), stocks = all.filter((s) => price(s) != null), unknown = all.filter((s) => price(s) == null);
  if (!all.length) return null;
  const year = today.slice(0, 4), y = tax.years[year] ?? { short: 0, long: 0 }, me = { status: status || "single" as const, income, short: y.short, long: y.long }, ready = status !== "" && income > 0;
  const selling = stocks.filter((s) => picked.selling.includes(s)), x = ifSold(tax.lots.filter((l) => selling.includes(l.s)), tax.recent, price, { today, ...me });
  const { sales, pay } = onSales({ year, ...me }), rest = tens(pay), now = tens(sales), after = tens(sales + x.tax), change = after - now, saves = x.tax - x.taxLong;
  const gain = (s: string) => tax.lots.reduce((t, l) => (l.s === s ? t + l.shares * (price(s)! - l.paid) : t), 0);
  const made = tens(selling.reduce((t, s) => t + gain(s), 0)), left = made - change, most = Math.max(Math.abs(made), Math.abs(change), 1), bar = (v: number) => ({ width: `${(Math.abs(v) / most) * 100}%` });

  return (
    <section aria-labelledby="tax-today" className={styles.today}>
      <h2 id="tax-today">What if you sold some today?</h2>
      {!stocks.length ? <p className={styles.under}>Loading prices…</p> : <>
        <p className={styles.under}>Tap stocks to see what selling them would do to your tax.</p>
        <div className={styles.pick}>
          {stocks.map((s) => { const g = gain(s), on = selling.includes(s); return <button key={s} type="button" className={g < 0 ? styles.loss : styles.gain} aria-pressed={on} onClick={() => pick({ selling: on ? selling.filter((o) => o !== s) : [...selling, s] })}><b>{s}</b> <span>{g < 0 ? "−" : "+"}{usd(Math.abs(g), 0)}</span></button>; })}
          {stocks.length > 1 && <button type="button" className="link" onClick={() => pick({ selling: selling.length ? [] : stocks })}>{selling.length ? "Clear" : "All"}</button>}
        </div>
        {!ready ? <p>Answer the two questions above to see your tax.</p> : (
          <div className={styles.after} aria-live="polite">
            <dl>
              <div><dt>{year} tax from your portfolio now</dt><dd>{signed(now)}</dd></div>
              {selling.length > 0 && <div><dt>If you sold {selling.length === 1 ? selling[0] : `these ${selling.length}`}</dt><dd>{signed(after)}</dd></div>}
              {selling.length > 0 && <div className={styles.change}><dt>Difference</dt><dd>{change ? `${usd(Math.abs(change), 0)} ${change < 0 ? "lower" : "higher"}` : "None"}</dd></div>}
            </dl>
            {selling.length > 0 && <>
              <h3>{made < 0 ? "The loss" : "The gain"} against the tax</h3>
              <dl className={styles.pair}>
                <div className={made < 0 ? styles.loss : styles.gain}><dt>{made < 0 ? "Loss" : "Gain"} on {selling.length === 1 ? selling[0] : `these ${selling.length}`} at today’s price</dt><dd><i aria-hidden="true" style={bar(made)} /><b>{signed(made)}</b></dd></div>
                <div><dt>{change < 0 ? "Tax you’d save" : "Tax it would add"}</dt><dd><i aria-hidden="true" style={bar(change)} /><b>{usd(Math.abs(change), 0)}</b></dd></div>
              </dl>
              <p className={styles.sum}>{left ? <>With the tax counted, you’d be about <b>{usd(Math.abs(left), 0)} {left < 0 ? "down" : "up"}</b> on {selling.length === 1 ? "it" : "them"}.</> : "With the tax counted, you’d be about even."}</p>
            </>}
            {Math.min(now, after) < 0 && <p>A minus is taken off your income tax.</p>}
            <p><b>Your income tax</b> is separate: about {signed(rest)}{selling.length ? ", the same either way" : ""}. Both together: {selling.length && change ? `${signed(rest + after)} instead of ${signed(rest + now)}` : signed(rest + now)}.</p>
            {selling.length > 0 && <p>You’d get about {about(x.worth)} from the sale.</p>}
            {x.tax <= -1 && <p>{y.short + y.long > 0 ? "The losses here cancel gains you already took this year." : "A loss takes a little off the tax on your other income."} This holds only if none of these is bought again within 30 days, in any account.</p>}
            {x.all && saves >= SMALL && <p>Held for over a year first, the tax would be about {about(saves)} less than if sold today, at the same price. The last share passes one year on {day(x.all)}. The price can move by more than that before then.</p>}
            {x.over >= 1 && <p>About {about(x.over)} of losses would be left for later years.</p>}
            {x.blocked >= 1 && <p>Not counted: {about(x.blocked)} of losses, blocked by a purchase in your IRA.</p>}
          </div>
        )}
      </>}
      <details className={styles.fine}>
        <summary>What this estimate leaves out</summary>
        <p>State tax, dividends, other gains and losses, credits, and losses carried over from earlier years. Gold and silver funds can be taxed at a higher rate. Shares in an IRA are not in it.</p>
        <p>We use the IRS rates for {ratesOf(today.slice(0, 4))} and the standard deduction, and count what you already sold this year. All of it is federal tax. Not tax advice.</p>
        {unknown.length > 0 && <p><b>No price yet:</b> {names(unknown)}.</p>}
      </details>
    </section>
  );
}
