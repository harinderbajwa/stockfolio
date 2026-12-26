"use client";

import { useState } from "react";
import type { Known } from "@/lib/known";
import { patternsFor, sureness } from "@/lib/patterns";
import { DECISIONS, SURE, type Sure } from "@/lib/plans";
import { usePastDecisions } from "./past-decisions";
import type { Moment, PlanStore, Snapshot } from "./plan-store";

/** "What did you decide?", how sure they are and why. For their plan and for the fresh look. */
export function Decide({ sym, owns, moment, said, known, state, store, done }: { sym: string; owns: boolean; moment: Moment; /** their answer today to "Is your reason still true?" */ said: string | null; /** what our research shows now, to keep with the decision */ known: () => Known; state: Snapshot; store: PlanStore; done: (what: string) => void }) {
  const [busy, setBusy] = useState(false), [picked, setPicked] = useState(""), [because, setBecause] = useState(""), past = usePastDecisions();
  async function decide(what: string, how?: Sure) {
    setBusy(true);
    const saved = await store.note(sym, "decision", what, moment, { facts: known(), ...(how && { sure: how, ...(because.trim() && { why: because.trim() }) }) });
    setBusy(false);
    if (saved) { setPicked(""); setBecause(""); done(what); }
  }
  if (!picked) return <>
    <b>What did you decide?</b>
    <div className="pl-chips">{(owns ? DECISIONS.owner : DECISIONS.other).map((d) => <button key={d} type="button" disabled={busy} onClick={() => (state.reviews ? setPicked(d) : void decide(d))}>{d}</button>)}</div>
  </>;
  const seen = past ? patternsFor(past, picked, owns, said) : [], sure = past ? sureness(past) : {};
  return <>
    <div className="pl-row"><b>{picked}. How sure are you?</b><button type="button" className="link" onClick={() => setPicked("")}>Back</button></div>
    <input className="pl-because" type="text" maxLength={500} aria-label="Why, in a few words" placeholder="Why, in a few words (if you like)" value={because} onChange={(e) => setBecause(e.target.value)} />
    <div className="pl-chips">{(Object.keys(SURE) as Sure[]).map((k) => <button key={k} type="button" disabled={busy} onClick={() => void decide(picked, k)}>{SURE[k]}{sure[k] && <small>, {sure[k]}</small>}</button>)}</div>
    {seen.map((s) => <p key={s} className="pl-past">{s}</p>)}
    {past && !seen.length && !Object.keys(sure).length && <p className="pl-past">Too few past decisions to show a pattern yet.</p>}
  </>;
}
