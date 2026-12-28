"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Outlook } from "@/lib/chart-rules/outlook";
import { clean, neat, usd } from "@/lib/plans";
import type { Item, PlanStore } from "./plan-store";

// Past prices as a hill, the likely range ahead as a fan, and the member's own prices as lines. How far back and
// ahead it looks follows their time frame (chart-rules/outlook.js). A dashed line shows where the price would be if it had moved
// like the market since its high. The percentage on the range and the words for that line open what is behind them. The line to watch can be dragged, or moved with the arrow keys.

const X = 70, BARS = 84;
type Side = "below" | "above";

const price = (item: Item | undefined, kind: Side) => { const v = clean(kind, item?.rows.find((r) => r.kind === kind)?.value ?? ""); return v === null ? null : Number(v); };
const day = (t: string) => new Date(`${t}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export function Picture({ sym, name, past, span, now, outlook, about, item, store, canWatch, market, open, show }: {
  sym: string; name: string; past: { t: string; c: number }[]; span: { name: string; within: string; back: number; past: string; bars?: boolean }; now: number; outlook: Outlook | null; about: (v: number) => string;
  item: Item | undefined; store: PlanStore; canWatch: boolean;
  /** the price as the market moved, from its high on, and a few words when there is no fall to compare */ market: { line: { at: number; v: number }[]; word: string } | null;
  /** which of the two is open below */ open: string; show: (id: "fall" | "range") => void;
}) {
  const box = useRef<HTMLDivElement>(null), [frozen, setFrozen] = useState<[number, number] | null>(null), held = useRef<{ kind: Side | "new"; lo: number; hi: number } | null>(null);
  const below = price(item, "below"), above = price(item, "above"), ride = outlook?.low != null && outlook.high != null ? { low: outlook.low, high: outlook.high } : null;
  const n = Math.min(BARS, past.length), series = Array.from({ length: n }, (_, i) => (i === n - 1 ? now : past[Math.floor(((i + 1) * past.length) / n) - 1].c));

  const like = market?.line.at(-1)?.v ?? null;

  function domain(): [number, number] {
    const own = [...series, ...(ride ? [ride.low, ride.high] : [])], tall = Math.max(...own) - Math.min(...own) || now * 0.1;
    // their prices fit in too, unless that would flatten the rest, as a far price does over a few days
    const far = Math.max(tall, now * 0.1), extra = [below, above].filter((v): v is number => v != null && v > Math.min(...own) - far && v < Math.max(...own) + far);
    const beside = like != null && like < Math.max(...own) + far ? market!.line.map((p) => p.v) : [];
    const all = [...own, ...extra, ...beside], lo = Math.min(...all), hi = Math.max(...all), pad = (hi - lo || tall) * 0.13;
    const top = hi + pad * (beside.length ? 1.7 : 1), floor = lo - pad * 1.5;
    return [ride ? Math.min(floor, top - (top - ride.low) / 0.77) : floor, top]; // room for two lines of words under the range
  }
  const [lo, hi] = frozen ?? domain(), y = (v: number) => +(((hi - v) / (hi - lo)) * 100).toFixed(2), f = (v: number) => v.toFixed(2), seen = (v: number | null): v is number => v != null && v > lo && v < hi;

  const w = X / n;
  let front = "", side = "", fan = "", fanSide = "";
  series.forEach((v, i) => { const x = i * w, t = y(v); front += `M${f(x)} ${t}H${f(x + w * 0.58)}V100H${f(x)}Z`; side += `M${f(x)} ${t}L${f(x + w * 0.42)} ${f(t - 2.2)}H${f(x + w)}V100H${f(x + w * 0.58)}V${t}Z`; });
  if (ride) {
    const a = Math.log(ride.high / now), m = 26, fw = (100 - X) / m;
    for (let i = 1; i <= m; i++) { const k = Math.exp(a * Math.sqrt(i / m)), x = X + (i - 1) * fw, t = y(now * k), b = y(now / k); fan += `M${f(x + fw * 0.35)} ${t}H${f(x + fw * 0.8)}V${b}H${f(x + fw * 0.35)}Z`; fanSide += `M${f(x + fw * 0.8)} ${t}H${f(x + fw * 1.35)}V${b}H${f(x + fw * 0.8)}Z`; }
  }

  const path = market && like != null && seen(like) ? market.line.filter((p) => p.v > lo && p.v < hi).map((p, i) => `${i ? "L" : "M"}${f(p.at * X)} ${y(p.v)}`).join("") : "";

  // The line's name goes over its end, or under it when the stock did better, clear of the ball.
  const over = like != null && like >= now, end = path ? market!.line.filter((p) => p.at > 0.78 && p.v > lo && p.v < hi).map((p) => y(p.v)) : [];
  const named = over ? Math.min(...end, y(now) - 6) : Math.min(Math.max(...end, y(now) + 6), 82);

  const usual = now > 60 ? 1 : now > 10 ? 0.5 : 0.05, step = (hi - lo) / usual < 30 ? usual / 10 : usual, tidy = (v: number) => String(+(Math.round(v / step) * step).toFixed(2));
  /** Moves a line. Past today's price it watches the other side, unless that side has its own line. */
  function put(kind: Side | "new", v: number): Side | "new" {
    const to: Side = v < now ? "below" : "above", rows = store.get().items[sym]?.rows ?? [], value = tidy(v);
    if (!(Number(value) > 0) || (to !== kind && rows.some((r) => r.kind === to))) return kind;
    if (kind !== "new" && kind !== to) store.unwatch(sym, kind);
    store.watch(sym, to, value);
    return to;
  }
  // The line can change sides while it is dragged, which replaces the button, so the box follows the pointer.
  function grab(kind: Side | "new", e: PointerEvent) {
    if (e.button || !box.current) return;
    e.preventDefault();
    held.current = { kind, lo, hi };
    setFrozen([lo, hi]);
    box.current.setPointerCapture(e.pointerId);
  }
  function drag(e: PointerEvent) {
    const h = held.current;
    if (!h || !box.current) return;
    const r = box.current.getBoundingClientRect(), at = Math.min(0.97, Math.max(0.03, (e.clientY - r.top) / r.height));
    h.kind = put(h.kind, h.hi - at * (h.hi - h.lo));
  }
  const drop = () => { held.current = null; setFrozen(null); };
  function nudge(kind: Side | "new", v: number, e: KeyboardEvent) {
    const d = { ArrowUp: 1, ArrowDown: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    put(kind, Math.round(v / step) * step + d * step);
  }

  const none = below == null && above == null;
  // The words about the market sit at the bottom left, or higher up when one of their own prices is there (in % of the height).
  const taken = [...(seen(above) ? [y(above) - 16] : above != null ? [0] : []), ...(seen(below) ? [y(below)] : below != null ? [57] : [])];
  const spot = [73, 3, 21, 39, 55].find((t) => taken.every((k) => t + 14 <= k || t >= k + 16)) ?? 73;
  return (
    <div className="pl-pic" ref={box} onPointerMove={drag} onPointerUp={drop} onPointerCancel={drop}>
      <svg role="img" aria-label={`${name}: ${span.past.toLowerCase()}, now ${usd(now)}${ride ? `, likely between ${about(ride.low)} and ${about(ride.high)} ${span.within}${outlook!.note ? `, ${outlook!.note}` : ""}` : ""}${path ? `. If it had moved like the S&P 500 since its high: ${about(like!)}` : ""}`} viewBox="0 0 100 100" preserveAspectRatio="none">
        <path d={side} className="side" /><path d={front} className="front" /><path d={fanSide} className="fanside" /><path d={fan} className="fan" />
        {path && <><path d={path} className="market under" /><path d={path} className="market" /></>}
      </svg>
      {path && <div className="pl-tag named" style={{ top: `${named}%`, transform: over ? "translateY(-108%)" : "translateY(8%)" }}>S&amp;P 500</div>}
      {ride ? <>
        <div className="pl-tag end" style={{ top: `${y(ride.high)}%`, transform: "translateY(-112%)" }}>Likely high <b>{about(ride.high)}</b></div>
        <div className="pl-tag end" style={{ top: `${y(ride.low)}%`, transform: "translateY(12%)" }}>Likely low <b>{about(ride.low)}</b></div>
        <button type="button" className="pl-hit" style={{ top: `${(y(ride.high) + y(ride.low)) / 2}%` }} aria-expanded={open === "range"} aria-controls="pl-detail" onClick={() => show("range")}><b>{outlook!.inside}% chance</b> in this range</button>
      </> : <div className="pl-norange">{outlook?.why || "We have no tested range for this one."}</div>}
      <div className="ball pl-ball" style={{ left: `${X}%`, top: `${y(now)}%` }} />
      {([["above", above], ["below", below]] as const).map(([kind, v]) => seen(v) && (
        <div key={kind}>
          <div className="pl-line" style={{ top: `${y(v)}%` }} />
          <button type="button" className={`pl-grip ${kind}`} style={{ top: `${y(v)}%` }} onPointerDown={(e) => grab(kind, e)} onKeyDown={(e) => nudge(kind, v, e)}
            aria-label={`Look again ${kind} ${neat(v)}. Drag, or press the up and down arrow keys, to change it.`}><Arrows />Look again {kind} {neat(v)}</button>
        </div>
      ))}
      {none && canWatch && <button type="button" className="pl-grip new" style={{ top: `${Math.max(16, y(now))}%` }} onPointerDown={(e) => grab("new", e)} onKeyDown={(e) => nudge("new", now, e)}
        aria-label="Set a price to watch. Drag, or press the up and down arrow keys."><Arrows /><span className="wide">Drag me to a price to watch</span><span className="slim">Price to watch</span></button>}
      <div className="pl-tag soon">{span.name}<span>{outlook?.note.startsWith("with") ? ", report due" : ", up or down"}</span></div>
      {([["above", above], ["below", below]] as const).map(([kind, v]) => v != null && !seen(v) && <div key={kind} className={`pl-tag off ${kind}`}>{kind === "above" ? "↑" : "↓"} Look again {kind} {neat(v)}</div>)}
      {market && <button type="button" className="pl-beside" style={{ top: `${spot}%` }} aria-expanded={open === "fall"} aria-controls="pl-detail" onClick={() => show("fall")}>{path ? <><i aria-hidden="true" /><span><span className="wide">If it moved like the S&amp;P 500</span><span className="slim">Like the S&amp;P 500</span>: <b>{about(like!)}</b></span></> : <span>{market.word}</span>}</button>}
      <div className="pl-tag from">{span.bars || past.length >= span.back * 0.97 ? span.past : `Since ${day(past[0].t)}`}</div>
    </div>
  );
}

const Arrows = () => <svg aria-hidden="true" width="10" height="18" viewBox="0 0 10 18"><path d="M5 1 L9 6 H1 Z M5 17 L9 12 H1 Z" fill="currentColor" /></svg>;
