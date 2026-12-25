import Link from "next/link";
import type { Item } from "@/components/plans/plan-store";
import type { Line } from "@/lib/portfolio";
import { listed, sharedReasons } from "@/lib/shared-reasons";
import { chart, usd } from "./portfolio";
import styles from "./plans.module.css";

/** What several of their reasons mention, and how much of their money stands behind it. */
export function SharedReasons({ items, lines, worth }: { items: Record<string, Item>; lines: Line[]; worth: number }) {
  const own = new Map(lines.map((l) => [l.s, l])), order = [...new Set([...own.keys(), ...Object.keys(items)])];
  const all = sharedReasons(order.map((s) => ({ s, why: items[s]?.why ?? "" })));
  if (!all.length) return null;
  const rows = all.map((x) => {
    const mine = x.in.flatMap((s) => own.get(s) ?? []), known = mine.length > 0 && worth > 0 && mine.every((l) => l.worth != null), sum = mine.reduce((a, l) => a + (l.worth ?? 0), 0);
    return { ...x, sum: known ? sum : null, part: known ? sum / worth : 0 };
  }).sort((a, b) => b.part - a.part || b.in.length - a.in.length);
  return (
    <section className={`${styles.group} ${styles.shared}`} aria-label="What your reasons share">
      <h2>What your reasons share</h2>
      <ul>
        {rows.map((r) => (
          <li key={r.in.join()}>
            <b>{listed(r.about)}</b>
            {r.sum != null && <span className={styles.bar} aria-hidden="true"><i style={{ width: `${Math.min(100, r.part * 100)}%` }} /></span>}
            {r.sum != null && <span>{usd(r.sum, 0)}, {r.part < 0.01 ? "under 1" : Math.round(r.part * 100)}% of your stocks</span>}
            <span className={styles.in}>{r.in.map((s) => <Link key={s} href={chart(s)} prefetch={false}>{s}{!own.has(s) && <small> not owned</small>}</Link>)}</span>
          </li>
        ))}
      </ul>
      <p>If one changes, it touches every stock under it.</p>
      <p>We only look for the same words in your reasons.</p>
    </section>
  );
}
