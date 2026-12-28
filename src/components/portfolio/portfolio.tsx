"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useHoldPlan } from "@/components/hold-picker";
import { NotAdvice } from "@/components/not-advice";
import { shareWords } from "@/lib/chart-rules/position";
import type { RoleId } from "@/lib/hold";
import { watchQuotes } from "@/lib/live-quotes";
import { heldFor, outsideHours, sumUp, treemap, type History, type Holding, type Line, type Quote, type StockSignal, type Tone, type Totals } from "@/lib/portfolio";
import { extendedTime, extendedWhen, SESSION_NAMES } from "@/lib/session";
import styles from "./portfolio.module.css";

// The parts of the portfolio page (plans.tsx puts them together): the prices and totals, the map and the list of
// stocks. Every stock opens its chart. The directions come from /api/portfolio/signals.

export const usd = (v: number, digits = Math.abs(v) >= 1000 ? 0 : 2) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
export const change = (v: number) => `${v < 0 ? "−" : "+"}${usd(Math.abs(v))}`;
export const pct = (v: number) => `${v < 0 ? "−" : "+"}${(Math.abs(v) * 100).toFixed(1)}%`;
export const partOf = (v: number) => (v < 0.01 ? "under 1%" : `${Math.round(v * 100)}%`);
export const arrow = (v: number) => (v < 0 ? "▼" : "▲");
export const side = (v: number) => (v < 0 ? "neg" : "pos");
export const chart = (s: string) => `/charts#${encodeURIComponent(s)}`;
const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", year: "numeric" });

/** The colors on the map, in words. */
const GROUPS: { tone: Tone; icon: string; name: string }[] = [
  { tone: "up", icon: "▲", name: "Rising" },
  { tone: "wait", icon: "◷", name: "No clear direction" },
  { tone: "down", icon: "▼", name: "Falling" },
  { tone: "off", icon: "?", name: "Too new to read" },
];
const SORTS = { worth: "Biggest first", signal: "Falling first", gain: "Best gain first", loss: "Biggest loss first" };
type Sort = keyof typeof SORTS;
const URGENT = ["down", "none", "flat", "up"];

const BATCH = 8, AT_ONCE = 3, FEW = 12;
type Signals = Record<string, StockSignal | "failed">;

/** Reads the directions a few stocks at a time, biggest first, and shows them as they arrive. */
function useSignals(symbols: string, role: RoleId) {
  const [got, setGot] = useState<{ key: string; signals: Signals }>({ key: "", signals: {} });
  const [tries, setTries] = useState(0);
  const key = `${role}:${symbols}:${tries}`;
  useEffect(() => {
    const list = symbols ? symbols.split(",") : [], stop = new AbortController();
    let next = 0;
    async function worker() {
      while (next < list.length && !stop.signal.aborted) {
        const part = list.slice(next, (next += BATCH));
        let found: StockSignal[] = [];
        try {
          const r = await fetch(`/api/portfolio/signals?role=${role}&s=${part.map(encodeURIComponent).join(",")}`, { signal: stop.signal });
          if (r.ok) found = await r.json();
        } catch { /* shown as not checked */ }
        if (stop.signal.aborted) return;
        const add: Signals = Object.fromEntries(part.map((s) => [s, found.find((x) => x.s === s) ?? "failed"]));
        setGot((g) => ({ key, signals: { ...(g.key === key ? g.signals : {}), ...add } }));
      }
    }
    for (let i = 0; i < AT_ONCE; i++) worker();
    return () => stop.abort();
  }, [key, symbols, role]);
  return { signals: got.key === key ? got.signals : {}, retry: () => setTries((n) => n + 1) };
}

export type Props = { user: string; holdFor: RoleId | null; holdings: Holding[]; failed: boolean; /** what is wrong with a broker connection, if anything, and which part of the account page fixes it */ problem: { text: string; at: string } | null; /** how many average prices are estimates */ estimated: number };

/** Prices, totals, directions and what was sold. */
export function usePortfolio({ user, holdFor, holdings }: Props) {
  const router = useRouter();
  const plan = useHoldPlan(user, holdFor);
  const [quotes, setQuotes] = useState<Record<string, Quote> | null>(null);
  const [past, setPast] = useState<History>({ since: {}, sold: [] });
  const symbols = useMemo(
    () => holdings.toSorted((a, b) => (b.shares ?? 0) * (b.paid ?? 0) - (a.shares ?? 0) * (a.paid ?? 0)).map((h) => h.s).join(),
    [holdings],
  );
  const { signals, retry } = useSignals(symbols, plan.role);

  useEffect(() => {
    const list = symbols ? symbols.split(",") : [];
    return watchQuotes(() => list, (got) => setQuotes((old) => ({ ...old, ...got }))).stop;
  }, [symbols]);

  useEffect(() => {
    let gone = false;
    fetch("/api/portfolio/history").then((r) => (r.ok ? r.json() : null)).then((h) => { if (h && !gone) setPast(h); }).catch(() => {});
    // Bring connections up to date if they are due, then show what changed.
    fetch("/api/connections/sync", { method: "POST" }).then((r) => (r.ok ? r.json() : null)).then((r) => { if (r?.updated && !gone) router.refresh(); }).catch(() => {});
    return () => { gone = true; };
  }, [router]);

  const { lines, totals } = useMemo(() => sumUp(holdings, quotes ?? {}), [holdings, quotes]);
  const outside = useMemo(() => outsideHours(lines, quotes ?? {}), [lines, quotes]);
  const signal = (s: string) => { const x = signals[s]; return x === "failed" ? undefined : x; };
  const missed = Object.values(signals).filter((x) => x === "failed").length;
  return { plan, quotes, past, lines, totals, outside, signal, signals, retry, missed };
}

export const Failed = () => <main className="wrap"><h1>Your portfolio</h1><p className="notice error" role="alert">Could not load your stocks. Reload the page to try again.</p></main>;

export const count = (n: number) => `${n} ${n === 1 ? "stock" : "stocks"}`;

/** What the totals leave out. */
export function Uncounted({ quotes, totals, estimated }: { quotes: Record<string, Quote> | null; totals: Totals; estimated: number }) {
  return (
    <>
      {quotes && (totals.unpaid > 0 || totals.unpriced > 0) && (
        <p className={styles.fine}>
          {[totals.unpriced && `${count(totals.unpriced)} not counted: no share count or price`, totals.unpaid && `${count(totals.unpaid)} not in the gain: price paid not known`].filter(Boolean).join(". ")}.
        </p>
      )}
      {estimated > 0 && (
        <p className={styles.fine}>
          The price paid is an estimate for {count(estimated)} you sold part of. <Link href="/account#averages">Enter the average Robinhood shows</Link>
        </p>
      )}
    </>
  );
}

export function FinePrint({ outside }: { outside: boolean }) {
  return (
    <>
      <NotAdvice />
      <details className={styles.fine}>
        <summary>About these numbers</summary>
        Stocks and ETFs only, without cash or options, so totals can differ from your broker&apos;s. Prices update every 15 seconds while the market is open, and may be delayed.
        {" "}{outside && "Worth and gains use the last regular price. Pre-market, after-hours and overnight prices are shown apart, because few shares trade then. Overnight prices come without a time and can be hours old. "}
        The direction of a stock comes from its price only.
      </details>
    </>
  );
}

export type Signal = (s: string) => StockSignal | undefined;

/** Every stock as a tile: the size is how much money is in it, the color its direction. */
export function StockMap({ lines, signal, onRest }: { lines: Line[]; signal: Signal; /** opens the list of all stocks */ onRest: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [over, setOver] = useState<string | null>(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);

  const height = 400;
  const priced = lines.filter((l) => l.worth != null).sort((a, b) => b.worth! - a.worth!);
  // Tiles too small to read are put together in one.
  const shown = priced.filter((l, i) => i < (width < 560 ? 12 : 24) && l.part! * width * height >= 1500);
  const small = priced.length - shown.length > 1 ? priced.slice(shown.length) : [];
  const big = small.length ? shown : priced;
  const tiles = treemap<Line | null>(
    [...big.map((l) => ({ item: l, value: l.worth! })), ...(small.length ? [{ item: null, value: small.reduce((t, l) => t + l.worth!, 0) }] : [])],
    width, height,
  );
  const tip = tiles.find((t) => t.item && t.item.s === over), at = tip?.item;
  const found = at && signal(at.s);
  const groups = GROUPS.map((g) => ({ ...g, n: priced.filter((l) => signal(l.s)?.tone === g.tone).length })).filter((g) => g.n);

  return (
    <div>
      <div className={styles.key}>
        <span>Bigger tile = more of your money</span>
        {groups.map((g) => <span key={g.tone} className={styles[g.tone]}><i aria-hidden="true">{g.icon}</i> {g.name} <b>{g.n}</b></span>)}
      </div>
      <div className={styles.map} ref={box} style={{ height }} onMouseLeave={() => setOver(null)}>
        {tiles.map(({ item: l, x, y, w, h }) => {
          const place = { left: x, top: y, width: Math.max(0, w - 2), height: Math.max(0, h - 2) };
          if (!l) return <a key="rest" href="#all" onClick={(e) => { e.preventDefault(); onRest(); }} className={`${styles.tile} ${styles.rest}`} style={place} aria-label={`${small.length} smaller stocks`}>{w > 62 && h > 24 && <b>+{small.length} more</b>}</a>;
          const s = signal(l.s), word = s?.title ?? "";
          return (
            <Link key={l.s} href={chart(l.s)} prefetch={false} style={place} className={`${styles.tile} ${s ? styles[s.tone] : ""}`}
              onMouseEnter={() => setOver(l.s)} onFocus={() => setOver(l.s)} onBlur={() => setOver(null)}
              aria-label={`${l.s}, ${partOf(l.part!)} of your money${s ? `, ${s.title}` : ""}`}>
              {w > l.s.length * 10 + 16 && h > 26 && <b>{l.s}</b>}
              {w > 60 && h > 52 && <span>{partOf(l.part!)}</span>}
              {s && w > word.length * 7.5 + 34 && h > 84 && <em><i aria-hidden="true">{s.icon}</i> {word}</em>}
            </Link>
          );
        })}
        {tip && at && (
          <div className={styles.tip} aria-hidden="true" style={{ left: Math.min(Math.max(tip.x + tip.w / 2, 130), width - 130), ...(tip.y + tip.h / 2 < height / 2 ? { top: tip.y + Math.min(tip.h, 96) + 4 } : { bottom: height - tip.y + 4 }) }}>
            <b>{at.s}</b> {usd(at.worth!)} · {partOf(at.part!)}
            {at.gainPct != null && <div>{arrow(at.gainPct)} {pct(at.gainPct)} since you bought</div>}
            {found && <div>{found.icon} {found.title}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

export function Spark({ data, up }: { data: number[]; up: boolean }) {
  if (data.length < 2) return null;
  const lo = Math.min(...data), hi = Math.max(...data), W = 120, H = 32;
  const y = (v: number) => (hi === lo ? H / 2 : H - 3 - ((v - lo) / (hi - lo)) * (H - 6));
  const d = data.map((v, i) => `${i ? "L" : "M"}${((i / (data.length - 1)) * W).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  return (
    <span className={styles.trace} aria-hidden="true">
      <svg className={`${styles.spark} ${up ? "pos" : "neg"}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <i className="ball" style={{ top: y(data[data.length - 1]) }} />
    </span>
  );
}

function StockRow({ l, s, q, quoted, since, top }: { l: Line; s?: StockSignal | "failed"; q?: Quote; quoted: boolean; since?: string; top: number }) {
  const ok = s && s !== "failed" ? s : null, ext = q?.ext, moved = ext ? ext.price / q!.price - 1 : 0;
  return (
    <li>
      <Link href={chart(l.s)} prefetch={false} className={styles.row}>
        <span className={styles.who}>
          <b>{l.s}</b>{ok && ok.name !== l.s && <span className={styles.name}>{ok.name}</span>}
          <small>{[l.shares && shareWords(l.shares), l.paid && `paid ${usd(l.paid, 2)}`, since && `held ${heldFor(since)}`].filter(Boolean).join(" · ")}</small>
        </span>
        <span className={styles.line}>{ok && <Spark data={ok.spark} up={ok.spark[ok.spark.length - 1] >= ok.spark[0]} />}</span>
        <span className={styles.worth}>
          {l.worth != null ? <><b>{usd(l.worth)}</b><span className={styles.meter} title={`${partOf(l.part!)} of your money`}><i style={{ width: `${(l.part! / top) * 100}%` }} /></span></>
            : quoted && <small>{l.shares ? "No price" : "Add your shares"}</small>}
          {ext && <small className={styles.ext} title={ext.at == null ? extendedWhen(ext) : `${SESSION_NAMES[ext.session]} at ${extendedTime(ext.at)}`}>{SESSION_NAMES[ext.session]} {usd(ext.price, 2)} <span className={side(moved)}>{pct(moved)}</span></small>}
        </span>
        <span className={styles.gain}>{l.gainPct != null && <><b className={side(l.gainPct)}><i aria-hidden="true">{arrow(l.gainPct)}</i> {pct(l.gainPct)}</b>{l.gain != null && <small>{change(l.gain)}</small>}</>}</span>
        <span className={styles.signal}>
          <span className={`${styles.pill} ${ok ? styles[ok.tone] : ""}`}>
            {ok ? <><i aria-hidden="true">{ok.icon}</i> {ok.title}</> : s ? "Not checked" : "Checking…"}
          </span>
        </span>
      </Link>
    </li>
  );
}

export function Stocks({ lines, signals, quotes, since }: { lines: Line[]; signals: Signals; quotes: Record<string, Quote> | null; since: History["since"] }) {
  const [sort, setSort] = useState<Sort>("worth");
  const [all, setAll] = useState(false);
  const rank = (l: Line) => { const s = signals[l.s]; return s && s !== "failed" ? URGENT.indexOf(s.key) : URGENT.length; };
  const worth = (a: Line, b: Line) => (b.worth ?? -1) - (a.worth ?? -1) || (a.s < b.s ? -1 : 1);
  const by: Record<Sort, (a: Line, b: Line) => number> = {
    worth,
    signal: (a, b) => rank(a) - rank(b) || worth(a, b),
    gain: (a, b) => (b.gain ?? -Infinity) - (a.gain ?? -Infinity) || worth(a, b),
    loss: (a, b) => (a.gain ?? Infinity) - (b.gain ?? Infinity) || worth(a, b),
  };
  const sorted = lines.toSorted(by[sort]);
  const top = Math.max(...lines.map((l) => l.part ?? 0));
  return (
    <section aria-labelledby="stocks" data-part="Your stocks">
      <div className={styles.listhead}>
        <h2 id="stocks">Your stocks <small>{lines.length}</small></h2>
        {lines.length > 1 && (
          <select aria-label="Order of your stocks" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        )}
      </div>
      <ul className={styles.rows}>
        {sorted.slice(0, all ? undefined : FEW).map((l) => <StockRow key={l.s} l={l} s={signals[l.s]} q={quotes?.[l.s]} quoted={!!quotes} since={since[l.s]} top={top} />)}
      </ul>
      {lines.length > FEW && <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${lines.length}`}</button>}
      <p className={styles.fine}>Lines show the last 6 months. Tap a stock to see its chart and your plan.</p>
    </section>
  );
}

export function Sold({ sold }: { sold: History["sold"] }) {
  const [all, setAll] = useState(false);
  const known = sold.filter((x) => x.gain != null), total = known.reduce((t, x) => t + x.gain!, 0);
  const sorted = sold.toSorted((a, b) => Math.abs(b.gain ?? 0) - Math.abs(a.gain ?? 0)), top = Math.max(...known.map((x) => Math.abs(x.gain!)), 1);
  return (
    <details className={styles.sold} data-part="Already sold">
      <summary><h2>Already sold</h2>{known.length > 0 && <b className={side(total)}>{arrow(total)} {change(total)}</b>}</summary>
      <ul>
        {sorted.slice(0, all ? undefined : FEW).map((x) => (
          <li key={x.s}>
            <Link href={chart(x.s)} prefetch={false}>
              <b>{x.s}</b>
              <small>{day(x.last)}</small>
              <span className={styles.track} aria-hidden="true">{x.gain != null && <i className={x.gain < 0 ? styles.loss : styles.profit} style={{ width: `${(Math.abs(x.gain) / top) * 50}%` }} />}</span>
              <span className={x.gain == null ? "muted" : side(x.gain)}>{x.gain == null ? "Price not known" : change(x.gain)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {sold.length > FEW && <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${sold.length}`}</button>}
      <p className={styles.fine}>From your Robinhood report, counting the oldest shares as sold first unless you entered Robinhood&apos;s average cost. Without dividends or fees.</p>
    </details>
  );
}
