"use client";

import { useState } from "react";
import { amountOf, LOSE_TEST, lossOf, spanFor, worstFall } from "@/lib/chart-rules/lose";
import type { Facts } from "./facts";

// A bad stretch and the worst fall so far, for an amount they type. The amount stays in the browser and is not saved,
// and it never comes from what they own: this is research about the stock, the same for everyone who types the same.

const usd = (v: number) => `$${v.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const month = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", year: "numeric" });

export function CouldLose({ x }: { x: Facts }) {
  const [text, setText] = useState("1,000"), amount = amountOf(text);
  if (x.basic || !x.stretch) return null;
  const { low, why, days } = x.stretch, T = LOSE_TEST[days as 21 | 63 | 252], worst = worstFall(x.daily);
  const bad = low !== null && amount ? lossOf(amount, 1 - low / x.now) : null, deep = worst && amount ? lossOf(amount, worst.part) : null;
  return (
    <section className="pl-lose" aria-label="What could I lose?">
      <div>
        <h2>What could I lose?</h2>
        <label>If I put in <span>$<input inputMode="decimal" autoComplete="off" value={text} maxLength={12} aria-invalid={!amount} onChange={(e) => setText(e.target.value)} onFocus={(e) => e.target.select()} /></span></label>
        <small>{amount ? "We don’t save the amount." : "Type an amount from $1."}</small>
      </div>
      <dl aria-live="polite">
        <div>
          <dt>A bad {T.name}</dt>
          {low === null ? <dd><small>{why}</small></dd> : <dd><b>{bad === null ? "–" : `−${usd(bad)}`}</b>{bad !== null && <span>leaves {usd(amount! - bad)}</span>}
            <small title={`Closing prices, ${LOSE_TEST.from} to ${LOSE_TEST.to}.`}>In our test of {LOSE_TEST.stocks} US stocks, prices fell further than this about {T.odds}. Around the 2008 crash it was {T.crash}.{spanFor(x.L.role) !== x.L.role && " One day is too short to show much, so this is a month."}</small></dd>}
        </div>
        {worst && <div>
          <dt>Its worst fall since {month(x.daily[0].t)}</dt>
          <dd><b>{deep === null ? "–" : `−${usd(deep)}`}</b>{deep !== null && <span>leaves {usd(amount! - deep)}</span>}
            <small>From its high in {month(worst.from)} to its low in {month(worst.to)}.{!x.fundItself && " If a company fails, all of it can be gone."}</small></dd>
        </div>}
      </dl>
    </section>
  );
}
