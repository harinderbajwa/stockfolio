import type { watchable } from "@/lib/chart-rules/points";
import { clean, type WatchKind, type WATCHES } from "@/lib/plans";
import type { Facts } from "./facts";
import type { Row } from "./plan-store";

// One thing that a plan watches, with its value to fill in. For the plan and for the guided journal.

export const day = (at: string) => new Date(at.length === 10 ? `${at}T12:00:00` : at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
export const part = (v: number) => `${Math.abs(v * 100).toFixed(Math.abs(v) < 0.0995 ? 1 : 0)}%`;
export type Can = ReturnType<typeof watchable>;
export const offered = (k: WatchKind, can: Can) => (k === "sales" ? can.sales != null : k === "letter" ? !!can.letter : k === "boss" ? can.boss : k === "ask" ? can.ask : true);

export function WatchRow({ w, r, x, can, fresh: hit, set, drop }: { w: (typeof WATCHES)[number]; r: Row; x: Facts; can: Can; fresh: boolean; set: (v: string) => void; drop: () => void }) {
  const v = clean(r.kind, r.value), n = Number(v), isPrice = r.kind === "below" || r.kind === "above", ny = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const now = r.kind === "sales" && can.sales != null ? `now ${can.sales.toFixed(1)}%` : r.kind === "letter" && can.letter ? `now ${can.letter}` : "";
  const already = v !== null && (r.kind === "below" ? n >= x.now : r.kind === "above" ? n <= x.now : r.kind === "letter" ? !!can.letter && can.letter >= v : r.kind === "date" && v <= ny);
  const told = r.hit_at ? `happened ${day(r.hit_at)}` : v === null ? now || "fill this in" : already ? "already true today"
    : isPrice ? `${part(n / x.now - 1)} away${x.outlook?.low != null && n > x.outlook.low && n < x.outlook.high! ? ", within range" : ""}` : r.kind === "ask" ? (can.next ? `next: ${day(can.next)}` : "") : now;
  const shared = { "aria-label": w.before, value: r.value, className: `w-${r.kind}` };
  return (
    <div className="pl-item">
      <span>{w.before}</span>
      {r.kind === "letter" ? <select {...shared} onChange={(e) => set(e.target.value)}><option value="">pick</option>{["C", "D", "E"].map((l) => <option key={l}>{l}</option>)}</select>
        : r.kind === "date" ? <input {...shared} type="date" onChange={(e) => set(e.target.value)} />
          : r.kind !== "boss" && <input {...shared} type="text" inputMode={r.kind === "ask" ? "text" : "decimal"} maxLength={r.kind === "ask" ? 300 : 12} placeholder={r.kind === "ask" ? "your question" : r.kind === "sales" ? "0" : "price"} onChange={(e) => set(e.target.value)} />}
      {w.after && <span>{w.after}</span>}
      <small className={hit || already ? "hot" : ""}>{told}</small>
      <button type="button" onClick={drop} aria-label={`Stop watching: ${w.before}`}>×</button>
    </div>
  );
}
