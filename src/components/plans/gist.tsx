import type { Fact } from "@/lib/chart-rules/conflict";
import type { Row } from "@/lib/chart-rules/points";

// The small pictures on the tiles and beside the direction of a stock. The words beside them say the same,
// so screen readers skip them.

/** Which way the price has been going: a line in steps that ends in an arrow. */
export function Direction({ side }: { side: number }) {
  const line = side > 0 ? "2 21 12 12 18 16 33 4" : side < 0 ? "2 3 12 12 18 8 33 20" : "2 12 9 6 17 18 25 6 33 12";
  const head = side > 0 ? "25 3 35 2 34 12" : side < 0 ? "25 21 35 22 34 12" : "";
  return <Art className={side > 0 ? "up" : side < 0 ? "down" : ""}><polyline points={line} />{head && <polyline points={head} />}</Art>;
}

/** The picture on a tile, drawn from its numbers. */
export function PointPicture({ row: { pic, a, b } }: { row: Row }) {
  if (pic === "trend") return <Direction side={a} />;
  if (pic === "falls") { // both moves hang from, or stand on, the same line: the stock in color, the other pale
    const up = Math.max(0, b), scale = 20 / (up - Math.min(a, b)), y = 2 + up * scale, tall = (v: number) => Math.max(2, Math.abs(v) * scale);
    return <Art><path d={`M2 ${y}H38`} strokeWidth="1.5" /><Bar x={6} y={y} h={tall(a)} className="down" /><Bar x={23} y={b > 0 ? y - tall(b) : y} h={tall(b)} className="soft" /></Art>;
  }
  if (pic === "high") return <Art><path d="M2 4H38" strokeDasharray="3 4" /><polyline points="2 22 12 13 18 17 29 9" className="soft" /><circle cx="31" cy="9" r="4" fill="currentColor" stroke="none" /></Art>;
  if (pic === "growth") { // a year ago pale, now in color
    const top = Math.max(a, b), h = (v: number) => Math.max(1.5, (v / top) * 21);
    return <Art><Bar x={6} y={22 - h(a)} h={h(a)} className="soft" /><Bar x={23} y={22 - h(b)} h={h(b)} className={b >= a ? "up" : "down"} /></Art>;
  }
  if (pic === "beat") // what analysts expected as a line, and the result above, on or below it
    return <Art><path d="M2 12H38" strokeDasharray="3 4" strokeWidth="1.5" /><circle cx="20" cy={12 - a * 7} r="4.5" fill="currentColor" stroke="none" className={a > 0 ? "up" : a < 0 ? "down" : ""} /></Art>;
  if (pic === "days") return <Art>{[5, 7, 4, a ? 21 : 6, 5].map((h, i) => <rect key={i} x={2 + i * 7.6} y={22 - h} width="5" height={h} fill="currentColor" stroke="none" className={a && i === 3 ? "" : "soft"} />)}</Art>;
  const h = [2, 4, 7, 11][a];
  return <Art><path d={`M2 12q3 ${-h * 2} 6 0t6 0 6 0 6 0 6 0 6 0`} /></Art>;
}

const Art = ({ className = "", children }: { className?: string; children: React.ReactNode }) => (
  <svg viewBox="0 0 40 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">{children}</svg>
);
const Bar = ({ x, y, h, className }: { x: number; y: number; h: number; className: string }) => <rect x={x} y={y} width="11" height={h} className={className} fill="currentColor" stroke="none" />;
/** One arrow in front of a fact. */
export const FactArrow = ({ fact }: { fact: Fact }) => <svg viewBox="0 0 16 24" className={fact.plain ? "plain" : ""} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><Arrow x={8} up={fact.up} /></svg>;
const Arrow = ({ x, up }: { x: number; up: boolean }) => <path d={up ? `M${x} 21V4m-6 6 6-7 6 7` : `M${x} 3v17m-6-6 6 7 6-7`} className={up ? "up" : "down"} />;
