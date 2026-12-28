"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { NotAdvice } from "@/components/not-advice";
import { shortName } from "@/lib/chart-rules/points";
import { acrossAll, BUYS, compare, FALLS, GAINS, isHolding, placeOf, runRule, SPANS, START, type Rule, type Trade } from "@/lib/chart-rules/rule";
import { StockSearch, type Found } from "./stock-search";
import { TipWays } from "./ways";
import styles from "./rule.module.css";

type Span = { runs: number; companies: number; ended: number; hold: number[]; market: number; crash: number; rules: number[][] };
type Stock = { symbol: string; name: string; days: string[]; closes: number[]; growth: number[]; market: (number | null)[] };
const FEW = 6;
const usd = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;
const about = (v: number) => usd(Math.round(v / 100) * 100);
const price = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD" });
const pct = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(100 * v).toFixed(1)}%`;
const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/**
 * "Test a rule": what a plain rule did with one stock, and with thousands of others, always next to simply holding. The same results
 * for everyone. The page never suggests another setting, and the rule stays in the browser.
 */
export function TestRule({ results }: { results: Record<string, Span> }) {
  const [rule, setRule] = useState<Rule>({ buy: 1, fall: 1, gain: 1 }), [spanId, setSpan] = useState("5");
  const [text, setText] = useState(""), [stock, setStock] = useState<Stock | "busy" | null>(null), [wrong, setWrong] = useState("");
  const [tried, setTried] = useState<number[]>([]);
  const last = useRef(0), span = SPANS.find((s) => s.id === spanId)!, holding = isHolding(rule);

  // A rule counts as tried once it has been on screen for a moment, not while its answers are still being changed.
  const place = placeOf(rule);
  useEffect(() => {
    if (holding) return;
    const timer = setTimeout(() => setTried((t) => (t.includes(place) ? t : [...t, place])), 2500);
    return () => clearTimeout(timer);
  }, [place, holding]);
  const set = (part: Partial<Rule>) => setRule({ ...rule, ...part });
  async function load(symbol: string) {
    const my = ++last.current;
    setStock("busy");
    setWrong("");
    let got: Stock | null = null, problem = "Prices could not be loaded just now. Please try again.";
    try {
      const r = await fetch(`/api/rule/${encodeURIComponent(symbol)}`), body = await r.json();
      if (r.ok) got = body;
      else problem = body.error ?? problem;
    } catch {}
    if (my !== last.current) return; // another stock was asked for since
    setStock(got);
    if (!got) setWrong(problem);
  }
  /** What was typed can be a ticker or a company's name. */
  async function submit(e: FormEvent) {
    e.preventDefault();
    const q = text.trim();
    if (!q) return;
    const my = ++last.current;
    setStock("busy");
    const found: Found[] = await fetch(`/api/search?q=${encodeURIComponent(q)}`).then((r) => (r.ok ? r.json() : [])).catch(() => []);
    if (my !== last.current) return;
    const s = found.find((m) => m.s === q.toUpperCase())?.s ?? found[0]?.s ?? q.toUpperCase();
    setText(s);
    load(s);
  }

  const one = stock !== "busy" ? stock : null, own = useMemo(() => one && runRule(rule, one, span.days), [one, rule, span.days]);
  const many = results[spanId], all = acrossAll(rule, many), called = one ? shortName(one.name, one.symbol) : "";
  const market = one && own ? START * (one.market.at(-1) ?? NaN) / (one.market[own.start] ?? NaN) : null, side = own ? compare(own.rule, own.hold) : 0;

  return (
    <main className={`wrap ${styles.page}`}>
      <TipWays open="rule" />
      <h1>Does the rule beat simply holding?</h1>

      <form className={styles.ask} data-guide="rule" onSubmit={submit}>
        <label className={styles.stock}>Stock
          <StockSearch value={text} type={setText} pick={(s) => { setText(s); load(s); }} />
        </label>
        <label className={styles.bought}>Bought
          <select value={rule.buy} onChange={(e) => set({ buy: +e.target.value })}>{BUYS.map((b, i) => <option key={b.id} value={i}>{b.name}</option>)}</select>
        </label>
        <label>Sold at a loss
          <select value={rule.fall} onChange={(e) => set({ fall: +e.target.value })}>{FALLS.map((f, i) => <option key={f.id} value={i}>{f.name}</option>)}</select>
        </label>
        <label>Sold at a gain
          <select value={rule.gain} onChange={(e) => set({ gain: +e.target.value })}>{GAINS.map((g, i) => <option key={g} value={i}>{g ? `Up ${g}%` : "Never"}</option>)}</select>
        </label>
        <label>Over
          <select value={spanId} onChange={(e) => setSpan(e.target.value)}>{SPANS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </label>
        <button className="primary" disabled={!text.trim() || stock === "busy"}>Test it</button>
      </form>

      <div aria-live="polite">
        {wrong && <p className="notice error">{wrong}</p>}
        {holding ? <p className={styles.wait}>That is simply holding. Change one of the answers to test a rule.</p> : (
          <div className={styles.both} data-guide="ruled">
            {stock === "busy" && <section className={styles.side}><p className={styles.wait}>Going through its prices…</p></section>}
            {one && !own && <section className={styles.side}><h2>{called} is too new</h2><p>It needs {spanId === "5" ? "six years" : "two years"} of prices for this test.</p></section>}
            {one && own && (
              <section className={styles.side}>
                <p className={styles.on}>On {called}</p>
                <h2>{!own.trades.length ? "The rule never bought" : side > 0 ? "The rule did better" : side < 0 ? "Holding did better" : "About the same"}</h2>
                <Bars rule={own.rule} hold={own.hold} market={market} of={called} say={usd} />
                <p className={styles.line}>{own.trades.length === 1 ? "1 purchase" : `${own.trades.length} purchases`}. Its money was in the stock {Math.round(100 * own.inside)}% of the time.</p>
              </section>
            )}
            <section className={styles.side}>
              <p className={styles.on}>The same rule on {many.companies.toLocaleString("en-US")} US companies</p>
              <h2>{all.side > 0 ? "The rule did better" : all.side < 0 ? "Holding did better" : "About the same"}</h2>
              <Bars rule={all.rule} hold={all.hold} market={all.market} of="the stock" say={about} />
              <p className={styles.line}>The rule ended ahead in <b>{all.won} of 100</b> tries.</p>
              <dl className={styles.more}>
                <div><dt>In a bad case, 1 in 10</dt><dd><b>{about(all.bad.rule)}</b> or less <span>holding {about(all.bad.hold)}</span></dd></div>
                <div><dt>Through the 2008 crash</dt><dd><b>{about(all.crash.rule)}</b> <span>holding {about(all.crash.hold)}</span></dd></div>
              </dl>
            </section>
          </div>
        )}
        {!holding && one && own && side > 0 && all.side <= 0 && <p className={styles.but}>It worked on {called}, but not across companies.</p>}
        {!holding && tried.length > 3 && <p className={styles.but}>You have tried {tried.length} rules. The more you try, the likelier one looks good by luck.</p>}
      </div>

      {!holding && one && own && own.trades.length > 0 && (
        <section className={styles.trades} aria-labelledby="trades">
          <h2 id="trades">Every purchase and sale of {called}</h2>
          <Picture stock={one} start={own.start} trades={own.trades} />
          <List key={`${one.symbol} ${placeOf(rule)} ${spanId}`} stock={one} trades={own.trades} />
        </section>
      )}

      <details className={styles.how}>
        <summary>How we test</summary>
        <p>We ran {many.rules.length - 1} rules on the same {many.companies.toLocaleString("en-US")} companies, {many.runs.toLocaleString("en-US")} times each, starting every three months from June 2012. {many.ended.toLocaleString("en-US")} of these companies were bought by another or ended along the way, and they count too. No rule beat holding by more than 1% on average.</p>
        <p>A rule reads the closing price and trades at the next day’s close. Each trade costs 0.1%. Waiting money earns what 3-month US Treasury bills paid. Dividends count, except for companies that are gone, where we don’t have them. Taxes are left out, and frequent trading usually means more of them.</p>
        <p>“Its high” is the highest close of the past year. A loss or gain counts from the price paid, and “its best” is the highest close since the purchase. “A little each month” is twelve equal parts over a year.</p>
        <p>After a sale, the signal has to go away and come back. With “right away” and “a little each month”, a sale is final.</p>
        <p>The 2008 figures start between September 2007 and June 2008, on 442 large companies that still trade today. That makes holding look better than it was.</p>
        <p>These years were mostly good ones for stocks. In a long bad stretch, a rule that waits can come out ahead. The past does not tell what comes next.</p>
        <p>Everyone who picks this rule sees the same. It stays in your browser, and nothing is saved.</p>
      </details>
      <NotAdvice />
    </main>
  );
}

function Bars({ rule, hold, market, of, say }: { rule: number; hold: number; market: number | null; of: string; say: (v: number) => string }) {
  const rows: [string, number, string][] = [["The rule", rule, "rule"], [`Holding ${of}`, hold, "hold"], ...(market && isFinite(market) ? [["Holding the S&P 500", market, "market"] as [string, number, string]] : [])];
  const most = Math.max(...rows.map((r) => r[1]));
  return (
    <>
      <p className={styles.from}>{usd(START)} became</p>
      <dl className={styles.bars}>
        {rows.map(([name, v, id]) => <div key={id} data-of={id}><dt>{name}</dt><dd><b>{say(v)}</b><i style={{ width: `${100 * v / most}%` }} aria-hidden="true" /></dd></div>)}
      </dl>
    </>
  );
}

/** The price over the test, with a dot at each purchase and sale. */
function Picture({ stock, start, trades }: { stock: Stock; start: number; trades: Trade[] }) {
  const W = 1000, H = 260, p = stock.closes.slice(start), top = Math.max(...p), low = Math.min(...p);
  const x = (i: number) => (i / (p.length - 1)) * W, y = (v: number) => 12 + (1 - (v - low) / (top - low || 1)) * (H - 24);
  const at = (i: number) => ({ left: `${x(i - start) / 10}%`, top: `${(y(stock.closes[i]) / H) * 100}%` });
  return (
    <figure className={styles.picture}>
      <div role="img" aria-label={`The price of ${stock.symbol} with ${trades.length} purchases and ${trades.filter((t) => t.end).length} sales`}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          {trades.map((t) => <rect key={`${t.from} ${t.to}`} x={x(t.from - start)} width={Math.max(1, x(t.to - start) - x(t.from - start))} y="0" height={H} />)}
          <path d={p.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("")} vectorEffect="non-scaling-stroke" />
        </svg>
        {trades.flatMap((t) => [<i key={`b${t.from}`} style={at(t.from)} />, ...(t.end ? [<i key={`s${t.from}`} data-sold="" style={at(t.to)} />] : [])])}
      </div>
      <figcaption><span>{day(stock.days[start])}</span><span className={styles.key}><i /> Bought <i data-sold="" /> Sold</span><span>{day(stock.days.at(-1)!)}</span></figcaption>
    </figure>
  );
}

function List({ stock, trades }: { stock: Stock; trades: Trade[] }) {
  const [all, setAll] = useState(false), newest = [...trades].reverse(), shown = all ? newest : newest.slice(0, FEW);
  const up = trades.filter((t) => t.gain > 0).length;
  return (
    <>
      <p className={styles.count}><b>{up}</b> of {trades.length} made money</p>
      <ol className={styles.list}>
        {shown.map((t) => (
          <li key={`${t.from} ${t.to}`}>
            <span><b>{day(stock.days[t.from])}</b> {price(stock.closes[t.from])}<small>{t.why}</small></span>
            <span>{t.end ? <><b>{day(stock.days[t.to])}</b> {price(stock.closes[t.to])}<small>{t.end}</small></> : <><b>Still held</b> {price(stock.closes[t.to])}<small>When the test ended</small></>}</span>
            <strong data-up={t.gain >= 0}>{pct(t.gain)}</strong>
          </li>
        ))}
      </ol>
      {trades.length > FEW && <button type="button" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${trades.length}`}</button>}
    </>
  );
}
