"use client";

import { useRef, useState } from "react";
import { JOURNAL } from "@/lib/assistant/journal";
import { clean, WATCHES, waitsFor } from "@/lib/plans";
import type { Facts } from "./facts";
import type { Item, Moment, PlanStore, Snapshot } from "./plan-store";
import { offered, WatchRow, type Can } from "./watch-row";

// The guided journal: a few fixed questions, one at a time, that fill in the member's own plan. It asks and keeps. It
// never comments on an answer, suggests one, or fills in a number. Everything is saved while they write.

type Props = { x: Facts; item: Item | undefined; can: Can; owns: boolean; /** the company in a few words */ name: string; moment: Moment; state: Snapshot; store: PlanStore; /** they did something, so it stays open */ begin: () => void; leave: () => void };

export function Journal({ x, item, can, owns, name, moment, state, store, begin, leave }: Props) {
  const steps = JOURNAL.filter((s) => s.id !== "right" || offered("ask", can)), [at, setAt] = useState(0), head = useRef<HTMLHeadingElement>(null);
  const sym = x.sym, rows = item?.rows ?? [], step = steps[at], end = !step, value = (kind: string) => rows.find((r) => r.kind === kind)?.value ?? "";
  function go(to: number) {
    if (step?.id === "why") void store.keepReason(sym, moment);
    begin(); setAt(to);
    requestAnimationFrame(() => head.current?.focus({ preventScroll: true }));
  }
  const watch = (kind: "ask" | "date", v: string) => { begin(); if (v) store.watch(sym, kind, v); else store.unwatch(sym, kind); };
  const wrong = WATCHES.filter((w) => w.kind !== "ask" && w.kind !== "date"), live = rows.filter((r) => clean(r.kind, r.value) !== null);
  const done = { why: !!item?.why.trim(), right: !!value("ask").trim(), wrong: live.some((r) => r.kind !== "ask" && r.kind !== "date"), then: !!item?.then_do.trim(), date: !!clean("date", value("date")) };

  return (
    <section className="pl-plan one pl-journal" aria-label="Your journal">
      <div>
        <div className="pl-row"><small>{end ? "Your journal" : `Your journal, question ${at + 1} of ${steps.length}`}</small><small role="status">{state.save === "failed" ? state.problem : state.save === "saving" ? "Saving…" : state.save === "saved" ? "Saved" : ""}</small></div>
        <ol className="pl-steps" aria-hidden="true">{steps.map((s, i) => <li key={s.id} className={done[s.id] ? "on" : i === at ? "at" : ""} />)}</ol>
        <h2 ref={head} tabIndex={-1}>{end ? "That is your plan" : at === 0 ? step.ask[owns ? 0 : 1].replace(" it?", ` ${name}?`) : step.ask[owns ? 0 : 1]}</h2>

        {step && <p>{step.hint}</p>}
        {step?.id === "why" && <textarea key="why" rows={2} maxLength={2000} aria-label={step.ask[0]} placeholder="I own it because…" value={item?.why ?? ""} onChange={(e) => { begin(); store.edit(sym, { why: e.target.value }); }} onBlur={() => void store.keepReason(sym, moment)} />}
        {step?.id === "right" && <textarea key="right" rows={2} maxLength={300} aria-label={step.ask[0]} placeholder="Did…?" value={value("ask")} onChange={(e) => watch("ask", e.target.value)} />}
        {step?.id === "then" && <textarea key="then" rows={2} maxLength={2000} aria-label={step.ask[0]} placeholder="I will…" value={item?.then_do ?? ""} onChange={(e) => { begin(); store.edit(sym, { then_do: e.target.value }); }} />}
        {step?.id === "date" && <input type="date" aria-label={step.ask[0]} min={new Date().toLocaleDateString("en-CA")} value={value("date")} onChange={(e) => watch("date", e.target.value)} />}
        {step?.id === "wrong" && <div className="pl-watch">
          {wrong.flatMap((w) => { const r = rows.find((q) => q.kind === w.kind); return r ? [<WatchRow key={w.kind} w={w} r={r} x={x} can={can} fresh={false} set={(v) => store.watch(sym, w.kind, v)} drop={() => store.unwatch(sym, w.kind)} />] : []; })}
          <div className="pl-chips">{wrong.filter((w) => !rows.some((r) => r.kind === w.kind) && offered(w.kind, can)).map((w) => <button key={w.kind} type="button" onClick={() => { begin(); store.watch(sym, w.kind, w.kind === "boss" ? "yes" : ""); }}>+ {w.chip}</button>)}</div>
        </div>}
        {end && <dl className="pl-told">
          {done.why && <div><dt>Your reason</dt><dd>“{item!.why.trim()}”</dd></div>}
          {live.length > 0 && <div><dt>{state.email !== false && item?.emails !== false ? "We email you about" : "We tell you here about"}</dt><dd>{waitsFor(live)}</dd></div>}
          {done.then && <div><dt>Then you will</dt><dd>{item!.then_do.trim()}</dd></div>}
          {!done.why && !live.length && !done.then && <div><dd>Nothing written yet. You can come back at any time.</dd></div>}
        </dl>}

        <div className="pl-answers">
          {end ? <button type="button" onClick={leave}>Done</button> : <button type="button" onClick={() => go(at + 1)}>{done[step.id] ? "Next" : "Skip"}</button>}
          {at > 0 && <button type="button" className="link" onClick={() => go(at - 1)}>Back</button>}
        </div>
        <p className="pl-foot">Other members can’t see it, and we don’t judge it.{!end && <button type="button" className="link" onClick={() => { if (step.id === "why") void store.keepReason(sym, moment); leave(); }}>Show everything at once</button>}</p>
      </div>
    </section>
  );
}
