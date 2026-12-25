"use client";

import { useState } from "react";
import { DECISIONS, SURE, type Sure } from "@/lib/plans";
import type { Moment, PlanStore, Snapshot } from "./plan-store";

/** "What did you decide?", how sure they are and why. For their plan and for the fresh look. */
export function Decide({ sym, owns, moment, state, store, done }: { sym: string; owns: boolean; moment: Moment; state: Snapshot; store: PlanStore; done: (what: string) => void }) {
  const [busy, setBusy] = useState(false), [picked, setPicked] = useState(""), [because, setBecause] = useState("");
  async function decide(what: string, how?: Sure) {
    setBusy(true);
    const saved = await store.note(sym, "decision", what, moment, how && { sure: how, ...(because.trim() && { why: because.trim() }) });
    setBusy(false);
    if (saved) { setPicked(""); setBecause(""); done(what); }
  }
  if (!picked) return <>
    <b>What did you decide?</b>
    <div className="pl-chips">{(owns ? DECISIONS.owner : DECISIONS.other).map((d) => <button key={d} type="button" disabled={busy} onClick={() => (state.reviews ? setPicked(d) : void decide(d))}>{d}</button>)}</div>
  </>;
  return <>
    <div className="pl-row"><b>{picked}. How sure are you?</b><button type="button" className="link" onClick={() => setPicked("")}>Back</button></div>
    <input className="pl-because" type="text" maxLength={500} aria-label="Why, in a few words" placeholder="Why, in a few words (if you like)" value={because} onChange={(e) => setBecause(e.target.value)} />
    <div className="pl-chips">{(Object.keys(SURE) as Sure[]).map((k) => <button key={k} type="button" disabled={busy} onClick={() => void decide(picked, k)}>{SURE[k]}</button>)}</div>
  </>;
}
