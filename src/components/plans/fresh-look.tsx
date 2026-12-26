"use client";

import { useState } from "react";
import { NotAdvice } from "@/components/not-advice";
import { readPoints, shortName } from "@/lib/chart-rules/points";
import { knownNow } from "@/lib/known";
import { ANSWERS, usd, type Answer } from "@/lib/plans";
import { Decide } from "./decide";
import type { Facts } from "./facts";
import type { Item, PlanStore, Snapshot } from "./plan-store";

// A fresh look at a stock they own: their reason beside today's research, and one question. What they paid, and
// so their gain or loss, is nowhere on the screen: stock-plan.css hides the rest of the page while this is open.

const WORD = { good: "Reassuring", look: "Worth a look", unknown: "We don’t know" } as const;
const today = (at: string | null) => !!at && new Date(at).toDateString() === new Date().toDateString();

/** Stocks they own and wrote a reason for, the one they looked at longest ago first. Not those answered today. */
export const toLookAt = (owned: string[], items: Snapshot["items"]) =>
  owned.map((s) => items[s]).filter((i): i is Item => !!i?.why.trim() && !today(i.answered_at)).sort((a, b) => (a.answered_at ?? "").localeCompare(b.answered_at ?? "") || a.symbol.localeCompare(b.symbol)).map((i) => i.symbol);

export const FreshWait = () => <section className="pl-fresh pl-wait" aria-busy="true"><p>Loading…</p></section>;

export function FreshLook({ x, item, state, store, rest, open, leave }: { x: Facts; item: Item; state: Snapshot; store: PlanStore; /** what else there is to look at */ rest: string[]; open: (sym: string) => void; leave: () => void }) {
  const [busy, setBusy] = useState(false), [said, setSaid] = useState<Answer | null>(null), [chose, setChose] = useState(""), points = readPoints(x).points;
  const moment = { price: x.now, owned: true, hold_for: x.L.role };
  async function answer(a: Answer) {
    setBusy(true);
    if (await store.answer(x.sym, a, moment)) setSaid(a);
    setBusy(false);
  }
  return (
    <section className="pl-fresh" aria-label="Fresh look">
      <div className="pl-row"><h1>A fresh look at {x.fundItself ? x.sym : shortName(x.name, x.sym)}</h1><button type="button" onClick={leave}>Leave</button></div>
      <p>It is {usd(x.now)} now. We hide what you paid, because it says nothing about the company.</p>
      <div className="pl-two">
        <div className="pl-reason">
          <span>You want to own it because</span>
          <blockquote>{item.why.trim()}</blockquote>
          {!said ? <>
            <b>Imagine you don’t own it yet. Does this still hold?</b>
            <div className="pl-answers">{(Object.keys(ANSWERS) as Answer[]).map((a) => <button key={a} type="button" disabled={busy} onClick={() => void answer(a)}>{ANSWERS[a]}</button>)}</div>
          </> : <>
            <b role="status">Noted: {ANSWERS[said]}{chose && `, ${chose}`}.</b>
            {!chose && <Decide sym={x.sym} owns moment={moment} said={ANSWERS[said]} known={() => knownNow(x)} state={state} store={store} done={setChose} />}
            <div className="pl-answers">{rest.length > 0 ? <button type="button" onClick={() => open(rest[0])}>Next: {rest[0]}</button> : <button type="button" onClick={leave}>Done</button>}</div>
            <span>{rest.length ? `${rest.length} more to look at.` : "That was the last one for today."}</span>
          </>}
          {state.save === "failed" && <p role="alert">{state.problem}</p>}
        </div>
        <div>
          <h2>What we see today</h2>
          <ul>{points.map((p) => <li key={p.id}><span>{p.label}</span><b>{p.tile}</b><span className={`pl-state ${p.state}`}><i aria-hidden="true" />{WORD[p.state]}</span></li>)}</ul>
          <small>Our research, the same for every member.</small>
        </div>
      </div>
      <NotAdvice />
    </section>
  );
}
