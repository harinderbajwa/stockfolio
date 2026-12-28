"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { clean } from "@/lib/plans";
import type { PlanStore, Snapshot } from "@/components/plans/plan-store";
import { EXAMPLES, type Answer } from "@/lib/assistant/answer";
import { chart } from "./portfolio";
import styles from "./ask.module.css";

// "Ask about your portfolio": the member's own stocks, trades and notes, answered with fixed calculations and fixed
// sentences. No AI. An alert is only set when they press the button.

type Got = { q: string; answer: Answer; to: string };

export function Ask({ state, store }: { state: Snapshot; store: PlanStore }) {
  const [q, setQ] = useState(""), [got, setGot] = useState<Got | null>(null), [busy, setBusy] = useState(""), [wrong, setWrong] = useState("");
  const last = useRef(0), box = useRef<HTMLInputElement>(null);

  async function ask(text: string) {
    const question = text.trim(), n = ++last.current;
    if (!question) return box.current?.focus();
    setQ(question); setBusy(question); setWrong("");
    let failed = "We could not reach the site. Try again.";
    try {
      const r = await fetch("/api/portfolio/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ q: question }) }), body = await r.json();
      if (n !== last.current) return;
      if (r.ok) { setGot({ q: question, ...body }); failed = ""; } else failed = body.error ?? failed;
    } catch { if (n !== last.current) return; }
    setWrong(failed); setBusy("");
  }
  const send = (e: FormEvent) => { e.preventDefault(); void ask(q); };

  return (
    <section className={styles.ask} aria-label="Ask about your portfolio">
      <form onSubmit={send}>
        <label htmlFor="ask">Ask about your portfolio</label>
        <div><input id="ask" ref={box} value={q} maxLength={300} autoComplete="off" placeholder="How much is in chip stocks?" onChange={(e) => setQ(e.target.value)} /><button type="submit" className="btn primary" disabled={!!busy}>{busy ? "Looking…" : "Ask"}</button></div>
      </form>
      {(!got || got.to === "unknown") && <Examples ask={ask} busy={!!busy} />}
      <div aria-live="polite">
        {wrong && <p className="notice error">{wrong}</p>}
        {got && !wrong && <Card key={got.q} got={got} ask={ask} close={() => { setGot(null); setQ(""); }} state={state} store={store} />}
      </div>
    </section>
  );
}

const Examples = ({ ask, busy }: { ask: (q: string) => void; busy: boolean }) => (
  <ul className={styles.examples}>{EXAMPLES.map((x) => <li key={x}><button type="button" disabled={busy} onClick={() => ask(x)}>{x}</button></li>)}</ul>
);

function Card({ got, ask, close, state, store }: { got: Got; ask: (q: string) => void; close: () => void; state: Snapshot; store: PlanStore }) {
  const a = got.answer, [all, setAll] = useState(false), lines = a.lines ?? [], shown = lines.slice(0, all ? undefined : 6);
  return (
    <article className={styles.card}>
      <header><h2>{a.title}</h2><button type="button" onClick={close} aria-label="Close this answer">×</button></header>
      {a.big && <p className={styles.big}><b className={a.big.tone}>{a.big.text}</b> <span>{a.big.label}</span></p>}
      {a.quote?.map((x) => <blockquote key={x.label}><p>“{x.text}”</p><footer>{x.label}</footer></blockquote>)}
      {a.says && <p>{a.says}</p>}
      {a.confirm && <Confirm of={a.confirm} state={state} store={store} />}
      {shown.length > 0 && <ul className={styles.lines}>{shown.map((l, i) => (
        <li key={i}><span>{l.stock ? <Link href={chart(l.stock)} prefetch={false}>{l.label}</Link> : l.label}{l.sub && <small>{l.sub}</small>}</span><b className={l.tone}>{l.text}</b></li>
      ))}</ul>}
      {(lines.length > 6 || !!a.links?.length) && <p className={styles.links}>
        {lines.length > 6 && <button type="button" className="link" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${lines.length}`}</button>}
        {/* "?…" asks the next question, and a file is not a page */}
        {a.links?.map((l) => (l.href[0] === "?" ? <button key={l.text} type="button" className="link" onClick={() => ask(l.href.slice(1))}>{l.text}</button>
          : l.href[0] === "#" || l.href === "/account/data" ? <a key={l.text} href={l.href}>{l.text}</a> : <Link key={l.text} href={l.href} prefetch={false}>{l.text}</Link>))}
      </p>}
      {!!a.notes?.length && <details><summary>Details</summary>{a.notes.map((n) => <p key={n}>{n}</p>)}</details>}
    </article>
  );
}

function Confirm({ of: c, state, store }: { of: NonNullable<Answer["confirm"]>; state: Snapshot; store: PlanStore }) {
  const [set, setSet] = useState(false), item = state.items[c.stock], saved = item?.rows.some((r) => r.kind === c.kind && r.saved === c.value), mail = state.email !== false && item?.emails !== false,
    joins = !!item?.together && item.rows.some((r) => r.kind !== c.kind && clean(r.kind, r.value) !== null), when = joins ? "when everything in this plan is true at once" : "when it happens";
  if (state.broken) return <p className="notice error">{state.broken}</p>;
  if (saved) return <p className={styles.done} role="status">✓ Set. {mail ? "We email you" : "We show it here"} {when}. <Link href={chart(c.stock)} prefetch={false}>See or change it</Link></p>;
  if (set && state.save === "failed") return <p className="notice error">{state.problem}</p>;
  return (
    <div className={styles.confirm}>
      {c.old && <p>{c.old}</p>}
      {joins && <p>Your plan waits until all its conditions are true, so this one counts together with them.</p>}
      <button type="button" className="btn primary" disabled={!state.ready || set} onClick={() => { setSet(true); store.watch(c.stock, c.kind, c.value); }}>{set ? "Saving…" : mail ? "Yes, email me" : "Yes, watch it"}</button>
      <small>{c.text}. Nothing is set until you press this.</small>
    </div>
  );
}
