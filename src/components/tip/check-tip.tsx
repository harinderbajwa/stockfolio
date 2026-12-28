"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { NotAdvice } from "@/components/not-advice";
import { INSIDER_TEST } from "@/lib/chart-rules/insiders";
import { shortName } from "@/lib/chart-rules/points";
import { promised, QUESTIONS, TIMES, TIP_TEST, type Card, type Now } from "@/lib/chart-rules/tip";
import { StockSearch, type Found } from "./stock-search";
import { TipWays } from "./ways";
import styles from "./tip.module.css";

type Answer = { symbol: string; name: string; now: Now; cards: Card[] };
/** What the managers bought. It comes after the rest, because the first look at a company takes a few seconds. */
type Bought = { big: string; text: string; url: string } | "busy" | "lost" | null;
const TAG = { look: "Worth a look", good: "Reassuring", unknown: "We don’t know" };

/** "Check a tip": enter a stock somebody recommended, see what the tip left out. Nothing about the member is used or saved. */
export function CheckTip() {
  const [text, setText] = useState(""), [target, setTarget] = useState(""), [days, setDays] = useState(63);
  const [got, setGot] = useState<Answer | "busy" | null>(null), [wrong, setWrong] = useState("");
  const [bought, setBought] = useState<Bought>(null);
  const last = useRef(0);

  async function check(symbol: string) {
    const my = ++last.current;
    setGot("busy");
    setWrong("");
    let problem = "It could not be checked just now. Please try again.", answer: Answer | null = null;
    try {
      const r = await fetch(`/api/tip/${encodeURIComponent(symbol)}`), body = await r.json();
      if (r.ok) answer = body;
      else problem = body.error ?? problem;
    } catch {}
    if (my !== last.current) return; // another stock was asked for since
    setGot(answer);
    if (!answer) return setWrong(problem);
    setBought("busy");
    const b: Bought = await fetch(`/api/insiders/${encodeURIComponent(symbol)}`).then((r) => (r.ok ? r.json() : "lost")).catch(() => "lost");
    if (my === last.current) setBought(b);
  }

  /** What was typed can be a ticker or a company's name. */
  async function submit(e: FormEvent) {
    e.preventDefault();
    const q = text.trim();
    if (!q) return;
    const my = ++last.current;
    setGot("busy");
    const found: Found[] = await fetch(`/api/search?q=${encodeURIComponent(q)}`).then((r) => (r.ok ? r.json() : [])).catch(() => []);
    if (my !== last.current) return;
    const s = found.find((m) => m.s === q.toUpperCase())?.s ?? found[0]?.s ?? q.toUpperCase();
    setText(s);
    check(s);
  }

  const answer = got !== "busy" ? got : null, price = Number(target.replace(/[$,\s]/g, ""));
  return (
    <main className={`wrap ${styles.page}`}>
      <TipWays open="tip" />
      <h1>Check a tip</h1>
      <p className={styles.intro}>Somebody told you about a stock? See what they left out.</p>

      <form className={styles.ask} data-guide="tip" onSubmit={submit}>
        <label className={styles.stock}>Which stock?
          <StockSearch value={text} type={setText} pick={(s) => { setText(s); check(s); }} />
        </label>
        <label>It will reach <span>(optional)</span>
          <input inputMode="decimal" autoComplete="off" placeholder="$" maxLength={12} value={target} onChange={(e) => setTarget(e.target.value)} />
        </label>
        <label>Within
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {TIMES.map((t) => <option key={t.id} value={t.days}>{t.name}</option>)}
          </select>
        </label>
        <button className="primary" disabled={!text.trim() || got === "busy"}>Check it</button>
      </form>

      <div aria-live="polite">
        {got === "busy" && <p className={styles.wait}>Looking it up…</p>}
        {wrong && <p className="notice error">{wrong}</p>}
        {answer && <Result {...answer} bought={bought} target={price > 0 && isFinite(price) ? price : null} days={days} />}
      </div>
    </main>
  );
}

/** Never "worth a look" or "reassuring": it has meant too little for that. */
function managers(b: Bought): Card[] {
  if (!b) return [];
  const [big, text] = b === "busy" ? ["Reading…", "Going through their reports to the SEC."] : b === "lost" ? ["Not loaded", "It could not be loaded just now."] : [b.big, b.text];
  return [{ id: "managers", label: "Did its managers buy shares?", big, text, state: b === "lost" ? "unknown" : null, more: typeof b === "object" ? { text: "See the reports", href: b.url } : undefined }];
}

function Result({ symbol, name, now, cards, bought, target, days }: Answer & { bought: Bought; target: number | null; days: number }) {
  const all = [promised(now, target, days), ...cards, ...managers(bought)], look = all.filter((c) => c.state === "look").length;
  return (
    <section aria-labelledby="left-out" data-guide="leftout">
      <h2 id="left-out">{shortName(name, symbol)}: {look ? `${look} ${look === 1 ? "thing" : "things"} worth a look` : "nothing stands out"}</h2>
      {!look && <p className={styles.but}>That alone doesn’t make it a good tip.</p>}
      <ul className={styles.cards}>{all.map((c) => (
        <li key={c.id} className={styles.card} data-state={c.state ?? undefined}>
          <h3>{c.label}</h3>
          <b>{c.big}</b>
          <p>{c.text}{c.more && <> <a href={c.more.href} target="_blank" rel="noreferrer">{c.more.text}</a></>}</p>
          {c.state && <span className={styles.tag}>{TAG[c.state]}</span>}
        </li>
      ))}
        <li className={`${styles.card} ${styles.ask3}`}>
          <h3>Ask whoever told you</h3>
          <ol>{QUESTIONS.map((q) => <li key={q}>{q}</li>)}</ol>
        </li>
      </ul>
      <p className={styles.next}><Link className="btn" href={`/charts#${encodeURIComponent(symbol)}`} prefetch={false}>See all research on {symbol}</Link></p>
      <details className={styles.how}>
        <summary>How we work this out</summary>
        <p>The odds of reaching a price are counted, not guessed: how often US stocks moved that far, for their usual swings, from {TIP_TEST.from} to {TIP_TEST.to}. We tried the result on {TIP_TEST.stocks} other stocks, and it was at most {TIP_TEST.off} points off. Companies that have left the market are missing, so the real odds may be a little different.</p>
        <p>We leave out what managers sold, because they sell for many reasons, such as taxes or a house. The figures on their purchases come from {INSIDER_TEST.from} to {INSIDER_TEST.to}, for the year after each one, next to stocks of a similar size and past half year.</p>
        <p>Everyone who enters this stock sees the same. We don’t use or save anything about you here, and the price you typed stays in your browser.</p>
      </details>
      <NotAdvice />
    </section>
  );
}
