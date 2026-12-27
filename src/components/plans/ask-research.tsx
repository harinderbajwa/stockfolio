"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { EXAMPLES, MAX_QUESTION, type Answer } from "@/lib/research-ai/rules.mjs";

// "Ask about our research": one question, answered by AI from the newest saved record of the stock on screen. Only
// the question and the stock are sent, not the time frame and nothing about the member. The figures under each
// sentence come from the record, not from the AI.

type Got = { q: string; answer: Answer; no: number; made_on: string };
const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export function AskResearch({ sym, name }: { sym: string; name: string }) {
  const [q, setQ] = useState(""), [got, setGot] = useState<Got | null>(null), [busy, setBusy] = useState(false), [wrong, setWrong] = useState("");
  const last = useRef(0), box = useRef<HTMLInputElement>(null);

  async function ask(text: string) {
    const question = text.trim(), n = ++last.current;
    if (!question) return box.current?.focus();
    setQ(question); setBusy(true); setWrong(""); setGot(null);
    let failed = "We could not reach the site. Try again.";
    try {
      const r = await fetch(`/api/research/${encodeURIComponent(sym)}/ask`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ q: question }) }), body = await r.json();
      if (n !== last.current) return;
      if (r.ok) { setGot({ q: question, ...body }); failed = ""; } else failed = body.error ?? failed;
    } catch { if (n !== last.current) return; }
    setWrong(failed); setBusy(false);
  }
  const send = (e: FormEvent) => { e.preventDefault(); void ask(q); };

  return (
    <section className="pl-ask" aria-label={`Ask about our research on ${name}`}>
      <form onSubmit={send}>
        <label htmlFor="pl-ask">Ask about our research on {name}</label>
        <div><input id="pl-ask" ref={box} value={q} maxLength={MAX_QUESTION} autoComplete="off" placeholder={EXAMPLES[0]} aria-describedby="pl-ask-note" onChange={(e) => setQ(e.target.value)} /><button type="submit" className="primary" disabled={busy}>{busy ? "Reading…" : "Ask"}</button></div>
        <small id="pl-ask-note">Answered by AI. Your question goes to Anthropic without your name. <Link href="/privacy" prefetch={false}>Your data</Link></small>
      </form>
      {(!got || got.answer.kind !== "ai") && <ul className="pl-ask-tries">{EXAMPLES.map((x) => <li key={x}><button type="button" disabled={busy} onClick={() => void ask(x)}>{x}</button></li>)}</ul>}
      <div aria-live="polite" aria-busy={busy}>
        {busy && <p className="pl-ask-wait">Reading our research. This takes up to a minute.</p>}
        {wrong && <p role="alert">{wrong}</p>}
        {got && <Card got={got} close={() => { setGot(null); setQ(""); }} />}
      </div>
    </section>
  );
}

function Card({ got: { q, answer, no, made_on }, close }: { got: Got; close: () => void }) {
  return (
    <article>
      <header><h2>{q}</h2><button type="button" onClick={close} aria-label="Close this answer">×</button></header>
      {answer.parts.map((p, i) => (
        <div key={i}>
          <p>{p.text}</p>
          {p.facts.length > 0 && <dl>{p.facts.map((f) => <div key={f.label + f.value}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>}
        </div>
      ))}
      {answer.stock && <p><a href={`#${encodeURIComponent(answer.stock)}`}>Open {answer.stock}</a></p>}
      {answer.kind === "personal" && <p><Link href="/portfolio" prefetch={false}>Open Portfolio</Link></p>}
      {["ai", "not-in-record", "advice", "forecast"].includes(answer.kind) && <footer>{answer.kind === "ai" ? "Sentences by AI, which can be wrong. Figures from" : "From"} our record {no}, {day(made_on)}. The same answer for everyone, not advice for you.</footer>}
    </article>
  );
}
