"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import type { Holding } from "@/lib/portfolio";
import { createClient } from "@/lib/supabase/client";
import styles from "./portfolio.module.css";

// Where a member types in what they own: how many shares, and what they paid. It is on Portfolio only, so that
// the research on Charts never knows. Kept in public.holdings, which only its owner can read. What a connected
// broker says goes first, so for those stocks only a price paid that the broker does not know is asked.

const number = (v: number | null) => (v == null ? "" : v.toLocaleString("en-US", { maximumFractionDigits: 6 }));
/** What they typed: a number above zero, null for nothing, or undefined when it is neither. */
function read(text: string, limit: number): number | null | undefined {
  const plain = text.replace(/[$,\s]/g, ""), v = Number(plain);
  return !plain ? null : v > 0 && v < limit ? v : undefined;
}

export function OwnStock({ holdings, first }: { holdings: Holding[]; /** nothing is entered yet, so the form is open */ first?: boolean }) {
  const router = useRouter(), id = useId(), form = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(!!first), [sym, setSym] = useState(""), [busy, setBusy] = useState(false), [note, setNote] = useState<{ bad?: boolean; text: string } | null>(null);
  const s = sym.trim().toUpperCase(), had = holdings.find((h) => h.s === s), broker = had?.broker, full = !!had?.brokerPaid;

  function done(text: string) {
    setNote({ text });
    setSym("");
    form.current?.reset();
    router.refresh();
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget), shares = read(String(data.get("shares") ?? ""), 1e9), paid = read(String(data.get("paid") ?? ""), 1e7);
    if (!s) return setNote({ bad: true, text: "Enter a ticker, such as AAPL." });
    if (shares === undefined) return setNote({ bad: true, text: "Enter the number of shares, such as 10." });
    if (paid === undefined) return setNote({ bad: true, text: "Enter a price per share, such as 182.50." });
    setBusy(true);
    setNote(null);
    // a new stock has to exist, or nothing on the page could be worked out for it
    const known = had ? true : await fetch(`/api/quotes?s=${encodeURIComponent(s)}`).then((r) => (r.ok ? r.json() : null)).then((q: { s: string }[] | null) => q && q.some((x) => x.s === s)).catch(() => null);
    if (known) {
      const { error } = await createClient().from("holdings").upsert({ symbol: s, owns: true, paid, ...(!broker && { shares }) }, { onConflict: "user_id,symbol" });
      if (error) setNote({ bad: true, text: "Could not save that. Try again." });
      else done(`${s} is saved.`);
    } else setNote({ bad: true, text: known === null ? "Could not check that ticker right now. Try again." : `We have no price for ${s}. Check the ticker.` });
    setBusy(false);
  }
  async function remove() {
    setBusy(true);
    setNote(null);
    const { error } = await createClient().from("holdings").delete().eq("symbol", s);
    if (error) setNote({ bad: true, text: "Could not remove that. Try again." });
    else done(`${s} is removed.`);
    setBusy(false);
  }

  return (
    <div className={styles.own} data-guide="own">
      {!first && <button type="button" aria-expanded={open} aria-controls={id} onClick={() => { setOpen(!open); setNote(null); }}>{open ? "Close" : "Add or change a stock"}</button>}
      {open && (
        <form id={id} ref={form} onSubmit={(e) => void save(e)} noValidate>
          <label>Ticker<input name="symbol" list={`${id}-list`} value={sym} onChange={(e) => { setSym(e.target.value); setNote(null); }} placeholder="AAPL" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={15} /></label>
          <datalist id={`${id}-list`}>{holdings.map((h) => <option key={h.s} value={h.s} />)}</datalist>
          {/* a new key fills in what is known about the stock they typed */}
          <label key={`shares ${had?.s}`}>Shares<input name="shares" inputMode="decimal" autoComplete="off" placeholder="10" defaultValue={number(had?.shares ?? null)} disabled={!!broker} /></label>
          <label key={`paid ${had?.s}`}>Price you paid per share<input name="paid" inputMode="decimal" autoComplete="off" placeholder="182.50" defaultValue={had?.paid == null ? "" : number(had.paid)} disabled={full} /></label>
          <button type="submit" className="primary" disabled={busy || full}>Save</button>
          {had && !broker && <button type="button" className="danger" disabled={busy} onClick={() => void remove()}>Remove {s}</button>}
          {broker && <p className={styles.fine}>{full ? `${s} comes from your broker, so it stays in step by itself.` : `The number of shares comes from your broker. It does not know what you paid.`} <Link href="/account">Your brokers</Link></p>}
        </form>
      )}
      {note && <p className={note.bad ? "notice error" : styles.fine} role={note.bad ? "alert" : "status"}>{note.text}</p>}
    </div>
  );
}

/** For a member without any stock. */
export function Empty() {
  return (
    <div className={`card ${styles.empty}`} data-guide="first">
      <p>Add what you own to see it all here, with your plan for each stock.</p>
      <p><Link href="/account#robinhood" className="btn primary">Bring in from Robinhood</Link></p>
      <h2>Or type in a stock</h2>
      <OwnStock holdings={[]} first />
    </div>
  );
}
