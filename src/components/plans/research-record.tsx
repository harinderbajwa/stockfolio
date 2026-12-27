"use client";

import { useEffect, useRef, useState } from "react";
import type { RecordPoint, ResearchRecord } from "@/lib/chart-rules/research";
import { HOLD } from "@/lib/chart-rules/plain";
import type { RoleId } from "@/lib/hold";
import { Direction } from "./gist";

// Which saved research record belongs to the stock on screen, and the records themselves in a window. The page is
// live; a record is what our research said after one close, the same for every member and never changed since.

type Listed = { no: number; made_on: string };
type Saved = Listed & { rules: number; content: ResearchRecord };
type Answer = { record: Saved; before: Saved | null };
const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

async function load<T>(url: string, signal: AbortSignal): Promise<T> {
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error();
  return r.json() as Promise<T>;
}

/** "Live now. Last saved as record 3 on Dec 24, 2026". Nothing for a stock without records. */
export function RecordLine({ sym, role }: { sym: string; role: RoleId }) {
  const [list, setList] = useState<Listed[]>([]), [open, setOpen] = useState(false);
  useEffect(() => {
    const stop = new AbortController();
    load<Listed[]>(`/api/research/${encodeURIComponent(sym)}`, stop.signal).then(setList).catch(() => {}); // the page is complete without it
    return () => stop.abort();
  }, [sym]);
  if (!list.length) return null;
  return (
    <p className="pl-saved">
      Live now. Last saved <button type="button" className="link" aria-haspopup="dialog" onClick={() => setOpen(true)}>{day(list[0].made_on)}, record {list[0].no}</button>
      {open && <RecordWindow sym={sym} role={role} list={list} close={() => setOpen(false)} />}
    </p>
  );
}

function RecordWindow({ sym, role, list, close }: { sym: string; role: RoleId; list: Listed[]; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null), [no, setNo] = useState(list[0].no), [time, setTime] = useState(role), [got, setGot] = useState<Record<number, Answer | "failed">>({}), at = got[no];
  useEffect(() => { box.current?.showModal(); }, []);
  useEffect(() => {
    if (at) return;
    const stop = new AbortController();
    load<Answer>(`/api/research/${encodeURIComponent(sym)}?no=${no}`, stop.signal).then((a) => setGot((g) => ({ ...g, [no]: a }))).catch(() => { if (!stop.signal.aborted) setGot((g) => ({ ...g, [no]: "failed" })); });
    return () => stop.abort();
  }, [sym, no, at]);
  return (
    <dialog ref={box} className="pl-record" aria-label={`Saved research records of ${sym}`} onClose={close} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div>
        <header><h2>{sym}: what our research said</h2><button type="button" onClick={close}>Close</button></header>
        <div className="pl-record-pick">
          <label>Record <select value={no} onChange={(e) => setNo(Number(e.target.value))}>{list.map((r, i) => <option key={r.no} value={r.no}>{r.no}: {day(r.made_on)}{i ? "" : " (newest)"}</option>)}</select></label>
          <label>Time frame <select value={time} onChange={(e) => setTime(e.target.value as RoleId)}>{(Object.keys(HOLD) as RoleId[]).map((id) => <option key={id} value={id}>{HOLD[id]}</option>)}</select></label>
        </div>
        {!at ? <p aria-busy="true">Loading…</p>
          : at === "failed" ? <p role="alert">We could not load this record. <button type="button" className="link" onClick={() => setGot((g) => Object.fromEntries(Object.entries(g).filter(([n]) => Number(n) !== no)))}>Try again</button></p>
            : <Page {...at} time={time} />}
      </div>
    </dialog>
  );
}

function Page({ record: { made_on, rules, content: c }, before, time }: Answer & { time: RoleId }) {
  const t = c.times[time], was = before?.content, then = new Map([...(was?.times[time].points ?? []), ...(was?.company ?? [])].map((p) => [p.id, p.tile]));
  // the range moves a little every day, so only the other points say what they were
  const old = (p: RecordPoint) => { const o = then.get(p.id); return o && o !== p.tile && p.id !== "range" ? o : null; };
  const [trend, ...rest] = [...t.points, ...c.company], word = old(trend);
  return (
    <>
      <p className="pl-record-gist"><Direction side={t.side} /><b>{t.word}</b> {t.when}, at ${c.price.toFixed(2)}{word && <em>Before: {word}</em>}</p>
      <ul>
        {rest.map((p) => (
          <li key={p.id}><span>{p.label}</span><div><b>{p.tile}</b>{old(p) && <em>Before: {old(p)}</em>}{!p.head.includes(p.tile) && <p>{p.head}</p>}</div></li>
        ))}
        {t.disagree.length > 0 && <li><span>Where the evidence disagrees</span><div>{t.disagree.map((d) => <p key={d.a + d.b}>{d.a}, but {d.b[0].toLowerCase() + d.b.slice(1)}</p>)}</div></li>}
      </ul>
      <details>
        <summary>Sources and every number</summary>
        <ul className="pl-record-from">{c.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.name}</a>{s.at && ` (${day(s.at)})`}</li>)}</ul>
        <dl>{[...t.points, ...c.company].flatMap((p) => p.used.map(([k, v]) => <div key={p.id + k}><dt>{k}</dt><dd>{v}</dd></div>))}</dl>
      </details>
      <p className="pl-record-note">Made from the close of {day(made_on)}, with version {rules} of our rules. Every member sees the same record, and it is never changed. News of the week is not in it.</p>
    </>
  );
}
