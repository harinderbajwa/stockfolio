"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { readLosses, riseAfter, sizeOf, type Loss, type Question } from "@/lib/losses.mjs";
import { treemap, type Line, type Quote } from "@/lib/portfolio";
import { daysTo, type TaxDates } from "@/lib/tax-dates.mjs";
import { chart, usd } from "./portfolio";
import { useTaxAnswer } from "./tax";
import { Asks, useAnswers } from "./tax-today";
import styles from "./losses.module.css";

// "Losses" on Portfolio: the stocks below what they paid, as boxes whose size answers the question they tapped, and what
// waiting, adding or selling does to the one they pick. The order is always the member's own question, never ours, and
// nothing here says what to do. The sums are in src/lib/losses.mjs.

const ASK: Record<Question, { name: string; title: string; under: string; bigger: string }> = {
  lost: { name: "Lost the most", title: "Where did I lose the most?", under: "below what you paid", bigger: "more dollars lost" },
  rise: { name: "Hardest to win back", title: "Which is hardest to win back?", under: "to get back to what you paid", bigger: "further to go" },
  tax: { name: "Most tax to save", title: "Where is the most tax to save?", under: "less tax if it were sold", bigger: "more tax saved" },
  part: { name: "Biggest part of my money", title: "Which takes up the most money?", under: "of your portfolio", bigger: "more of your money" },
  year: { name: "Soon held a year", title: "Which is soon held a year?", under: "until some pass one year", bigger: "sooner" },
};
const HEIGHT = 320, MOST = 1e9;
/** Days before the one-year mark from which it is mentioned below every stock. */
const SOON = 90;

const money = (v: number) => usd(v, 0), minus = (v: number) => `−${money(v)}`;
const pct = (v: number) => `${(v * 100).toLocaleString("en-US", { maximumFractionDigits: v < 0.0995 ? 1 : 0 })}%`;
/** An estimate, so to the nearest ten once it is large enough. */
const tens = (v: number) => (v < 100 ? Math.round(v) : Math.round(v / 10) * 10), about = (v: number) => money(tens(v));
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
const shares = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: n < 10 ? 2 : 0 })} ${n === 1 ? "share" : "shares"}`;
const names = (all: Loss[]) => all.map((x) => x.s).join(", ");
const figure = (x: Loss, ask: Question) => ({ lost: () => minus(x.lost), rise: () => `+${pct(x.rise)}`, tax: () => about(x.tax!), part: () => pct(x.part), year: () => days(x.year!.days) })[ask]();

export function Losses({ lines, quotes }: { lines: Line[]; quotes: Record<string, Quote> | null }) {
  const [ask, setAsk] = useState<Question>("lost"), [open, setOpen] = useState<string | null>(null), [picked, pick] = useAnswers(), [got, again] = useTaxAnswer();
  const report = got && got !== "failed" ? got : null, tax = report?.tax ?? null, today = report?.today ?? new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  if (!quotes) return <p className="muted" role="status">Loading prices…</p>;
  const all = readLosses(lines, tax, picked.status && picked.income ? { status: picked.status, income: picked.income } : null, today), unpaid = lines.filter((l) => l.worth == null || l.gain == null);
  const missing = unpaid.length > 0 && <p className={styles.under}>Not counted, as the shares, price paid or price is missing: {unpaid.map((l) => l.s).join(", ")}. <a href="#all">Add them</a></p>;
  if (!all.length) return <><p className={styles.clear}>{unpaid.length === lines.length ? "Add what you paid to see your stocks here." : "None of your stocks is below what you paid."}</p>{missing}</>;

  const needs = ask === "tax" || ask === "year", asked = ask !== "tax" || (picked.status !== "" && picked.income > 0);
  const list = all.filter((x) => sizeOf(x, ask) > 0).sort((a, b) => sizeOf(b, ask) - sizeOf(a, ask)), undated = needs && tax && asked ? all.filter((x) => !x.dated) : [], none = needs && tax && asked ? all.filter((x) => x.dated && !list.includes(x)) : [];
  const now = all.find((x) => x.s === open) ?? list[0];
  const wait = !needs ? null : got === null ? <p role="status">Going through your trades…</p>
    : got === "failed" ? <p role="alert">Could not read your trades. <button type="button" onClick={again}>Try again</button></p>
      : !tax ? <p>This needs the day of each purchase, which only Robinhood&apos;s account activity report has. <Link href="/account#robinhood">{got.off.length ? "Switch on your accounts" : "Upload your report"}</Link></p>
        : !asked ? <p>Answer the two questions above to see your tax.</p>
          : !list.length ? <p>{undated.length === all.length ? "These are not in your report, or not with the shares you own now." : ask === "tax" ? "A sale of any one of these would not lower your tax this year." : "All of these have been yours for over a year."}</p> : null;

  return (
    <div className={styles.page} data-part="Losses">
      <div>
        <h2>{ASK[ask].title}</h2>
        <p className={styles.under}>{all.length === 1 ? "One stock is" : `${all.length} stocks are`} below what you paid. Tap one.</p>
      </div>
      <div className={styles.asks} role="group" aria-label="Your question">
        {(Object.keys(ASK) as Question[]).map((q) => <button key={q} type="button" aria-pressed={q === ask} onClick={() => setAsk(q)}>{ASK[q].name}</button>)}
      </div>
      {ask === "tax" && tax && <Asks {...picked} pick={pick} />}
      {wait ?? <Boxes list={list} ask={ask} open={now?.s ?? null} onOpen={setOpen} />}
      {none.length > 0 && list.length > 0 && <p className={styles.under}>{ask === "tax" ? "No tax to save this year" : "Held for over a year"}: {names(none)}.</p>}
      {undated.length > 0 && undated.length < all.length && <p className={styles.under}>Not in your report, or not with the shares you own now: {names(undated)}.</p>}
      {now && !wait && <Ways key={now.s} x={now} tax={tax} today={today} state={got === null ? "loading" : got === "failed" ? "failed" : "ready"} picked={picked} pick={pick} />}
      {missing}
      <details className={styles.fine}>
        <summary>How we count, and what we can’t see</summary>
        <p>Everything is at the latest regular price, and the price can move at any time. Selling half counts the oldest shares first when your report has their dates, and half of the loss otherwise. So it can lose more or less than half.</p>
        <p>Tax is an estimate of this year’s federal tax for each stock sold on its own, so the savings do not add up. <a href="#tax">Taxes</a> works out several at once, and says what the estimate leaves out. It holds only if the stock is not bought again within 30 days, in any account.</p>
        <p>Not tax or investment advice.</p>
      </details>
    </div>
  );
}

function Boxes({ list, ask, open, onOpen }: { list: Loss[]; ask: Question; open: string | null; onOpen: (s: string) => void }) {
  const box = useRef<HTMLDivElement>(null), [width, setWidth] = useState(0);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);
  const total = list.reduce((t, x) => t + sizeOf(x, ask), 0), area = (x: Loss) => (sizeOf(x, ask) / total) * width * HEIGHT;
  // Boxes too small to read are buttons below.
  let shown = width ? list.filter((x, i) => i === 0 || (i < (width < 560 ? 10 : 20) && area(x) >= 3600)) : [];
  const lay = () => treemap(shown.map((x) => ({ item: x, value: sizeOf(x, ask) })), width, HEIGHT);
  let boxes = lay();
  while (shown.length > 1 && boxes.some((b) => b.w < 62 || b.h < 46)) { shown = shown.slice(0, -1); boxes = lay(); }
  const small = width ? list.slice(shown.length) : [];
  return (
    <div>
      <div className={styles.map} ref={box} style={{ height: HEIGHT }}>
        {boxes.map(({ item: x, x: left, y: top, w, h }) => {
          const deep = x.down >= 0.4, big = w > 110 && h > 84;
          return (
            <button key={x.s} type="button" aria-pressed={x.s === open} className={`${styles.box} ${deep ? styles.deep : ""} ${big ? "" : styles.tight}`} onClick={() => onOpen(x.s)}
              style={{ left, top, width: Math.max(0, w - 4), height: Math.max(0, h - 4), "--shade": `${Math.round(deep ? 86 + (x.down - 0.4) * 23 : 8 + x.down * 62)}%` } as React.CSSProperties}
              aria-label={`${x.s}: ${figure(x, ask)} ${ASK[ask].under}, down ${pct(x.down)}`}>
              <span>{x.s}</span><b>{figure(x, ask)}</b>{w > 190 && h > 92 && <small>{ASK[ask].under}</small>}
            </button>
          );
        })}
      </div>
      {small.length > 0 && <div className={styles.small}>{small.map((x) => <button key={x.s} type="button" aria-pressed={x.s === open} onClick={() => onOpen(x.s)}><b>{x.s}</b> {figure(x, ask)}</button>)}</div>}
      {list.length > 1 && <p className={styles.key}><span>Bigger box: {ASK[ask].bigger}</span><span>Stronger color: further below what you paid</span></p>}
    </div>
  );
}

/** What a sale at today's price locks in, and what is left of the loss after the tax it saves this year. The three figures shown add up. */
function Sale({ name, lost, tax, cash, why }: { name: string; lost: number; tax: number | null; cash: number; /** shown while the tax is not known */ why: ReactNode }) {
  const back = <dd>{money(cash)} back in cash</dd>;
  if (lost < 1) return <div><dt>{name}</dt><dd><b className="pos"><i aria-hidden="true">▲</i> {money(-lost)}</b></dd>{back}<dd>Gain on the oldest shares</dd></div>;
  return (
    <div>
      <dt>{name}</dt><dd><b className="neg"><i aria-hidden="true">▼</i> {minus(lost)}</b></dd>
      {back}
      <dd>{tax == null ? why : tax < 1 ? "No tax savings this year" : <><b className="neg">{money(Math.round(lost) - tens(tax))} loss</b> after {about(tax)} tax savings</>}</dd>
    </div>
  );
}

/** What each way out does to one stock, side by side. */
function Ways({ x, tax, today, state, picked, pick }: { x: Loss; tax: TaxDates | null; today: string; /** of their uploaded trades */ state: "loading" | "failed" | "ready"; picked: ReturnType<typeof useAnswers>[0]; pick: ReturnType<typeof useAnswers>[1] }) {
  const [asking, setAsking] = useState(false), answered = picked.status !== "" && picked.income > 0;
  const start = Math.max(1, Math.round(x.worth)), [text, setText] = useState(String(start));
  const typed = Number(text.replace(/[,$\s]/g, "")), amount = text.trim() && typed >= 0 && typed <= MOST ? typed : null;
  const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(Math.abs(daysTo(today, d)) > 300 && { year: "numeric" }) });
  const recent = tax?.recent.filter((r) => r.s === x.s) ?? [], mine = recent.filter((r) => !r.ira), ira = recent.filter((r) => r.ira), last = (all: typeof recent) => all.reduce((a, b) => (b.day > a.day ? b : a)), sold = tax?.open.find((o) => o.s === x.s && o.loss >= 1);
  const own = tax?.lots.filter((l) => l.s === x.s).reduce((t, l) => t + l.shares, 0) ?? 0, older = own - mine.reduce((t, r) => t + r.shares, 0) > 1e-6;
  const notes: ReactNode[] = [
    mine.length > 0 && older && <>Some were bought on {day(last(mine).day)}. If only part is sold before {day(last(mine).free)}, some of the loss may not count for tax yet.</>,
    ira.length > 0 && <>Some were bought in your {last(ira).account} on {day(last(ira).day)}. That can wipe out the tax loss of a sale before {day(last(ira).free)}.</>,
    x.tax != null && x.over >= 1 && <>If all were sold, about {about(x.over)} of losses would be left for later years.</>,
    sold && <>You sold some at a loss on {day(sold.day)}. A purchase before {day(sold.free)} would block that loss for tax.</>,
    x.year && x.year.days <= SOON && <>{x.year.all ? "All of them" : shares(x.year.shares)} {x.year.all || x.year.shares !== 1 ? "pass" : "passes"} one year from {day(x.year.day)}. From then on, a loss on them counts against long-term gains first.</>,
  ].filter(Boolean);
  const why = state === "loading" ? "Going through your trades…" : state === "failed" ? "Tax savings not counted"
    : !tax ? <Link href="/account#robinhood">Upload your report to see tax savings</Link>
      : !x.dated ? "Not in your report, so no tax savings shown"
        : !answered ? asking ? "Answer the two questions below" : <button type="button" className={styles.add} onClick={() => setAsking(true)}>Add your income to see tax savings</button>
          : "Tax savings not counted";
  return (
    <section className={styles.ways} aria-live="polite" aria-label={x.s}>
      <h3><Link href={chart(x.s)} prefetch={false}>{x.s}</Link>: down {pct(x.down)}, worth {money(x.worth)} now</h3>
      <dl>
        <div><dt>Waiting</dt><dd>+{pct(x.rise)}</dd><dd>is what it has to rise</dd></div>
        <div>
          <dt><label>Adding $<input inputMode="decimal" autoComplete="off" maxLength={12} aria-label={`Dollars added to ${x.s}`} aria-invalid={amount === null} value={text} onChange={(e) => setText(e.target.value)} onFocus={(e) => e.target.select()} /></label></dt>
          <dd>{amount === null ? "?" : `+${pct(riseAfter(x, amount))}`}</dd>
          <dd>{amount === null ? "Enter an amount" : <>to break even, with {money(x.worth + amount)} at risk</>}</dd>
        </div>
        <Sale name="Selling half" lost={x.half.lost} tax={x.half.tax} cash={x.worth / 2} why={x.tax != null && mine.length > 0 ? `Tax savings unclear until ${day(last(mine).free)}` : why} />
        <Sale name="Selling all" lost={x.lost} tax={x.tax} cash={x.worth} why={why} />
      </dl>
      {asking && <Asks {...picked} pick={pick} />}
      {notes.length > 0 && <ul>{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
      <p>What each one does, not what to do. Selling at a loss and adding within 30 days can block the loss for tax.</p>
    </section>
  );
}
