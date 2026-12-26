"use client";

import { useState } from "react";
import { NotAdvice } from "@/components/not-advice";
import { inRange, SPANS } from "@/lib/chart-rules/outlook";
import { readPoints, shortName, watchable } from "@/lib/chart-rules/points";
import { knownNow } from "@/lib/known";
import { ANSWERS, clean, fresh, STAND, standing, SURE, usd, WATCHES, type Answer, type WatchKind } from "@/lib/plans";
import type { CompanyFigures } from "@/lib/company-rating";
import { AlsoMentioned } from "./also";
import { Conflict } from "./conflict";
import { Decide } from "./decide";
import type { Facts } from "./facts";
import { Direction, PointPicture } from "./gist";
import { GrowthOdds } from "./odds";
import { Picture } from "./picture";
import { Proof } from "./proof";
import { SimilarPast } from "./similar";
import { lastReason, type Item, type Moment, type PlanStore, type Row, type Snapshot } from "./plan-store";
import "./stock-plan.css";

// One stock on one screen. Light: our research, the same for every member. Dark: their own plan, in their
// own words. We never suggest a price or a reason, and never say what to do.

const day = (at: string) => new Date(at.length === 10 ? `${at}T12:00:00` : at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const WORD = { good: "Reassuring", look: "Worth a look", unknown: "We don’t know" } as const;
const part = (v: number) => `${Math.abs(v * 100).toFixed(Math.abs(v) < 0.0995 ? 1 : 0)}%`;
const moved = (v: number) => (Math.abs(v) < 0.0005 ? "did not move" : `${v < 0 ? "fell" : "rose"} ${part(v)}`);

/** "Since you wrote that on Nov 9, CRDO fell 35% and the S&P 500 fell 6.5%." */
function since(x: Facts, at: string): string {
  const d = new Date(at).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const move = (rows: { t: string; c: number }[], now: number) => { const then = rows.findLast((b) => b.t <= d); return then ? now / then.c - 1 : null; };
  if (x.daily.at(-1)!.t <= d) return "";
  const own = move(x.daily, x.now), spy = x.market && x.sym !== "SPY" ? move(x.market, x.market.at(-1)!.c) : null;
  return own == null ? "" : `Since you wrote your reason on ${day(at)}, ${x.sym} ${moved(own)}${spy == null ? "" : ` and the S&P 500 ${moved(spy)}`}.`;
}

export function StockPlan({ x, state, store, fresh }: { x: Facts | null; state: Snapshot; store: PlanStore; /** opens the fresh look */ fresh: () => void }) {
  if (!x) return <section className="pl-wait" aria-busy="true"><p>Loading…</p></section>;
  return <Loaded key={x.sym} x={x} state={state} store={store} fresh={fresh} />;
}

function Loaded({ x, state, store, fresh }: { x: Facts; state: Snapshot; store: PlanStore; fresh: () => void }) {
  const read = readPoints(x), [at, setAt] = useState("trend"), [more, setMore] = useState(false), point = read.points.find((p) => p.id === at) ?? read.points[0], item = state.items[x.sym];
  return (
    <>
      <section className="pl-top" aria-label="Our research">
        <div className="pl-gist">
          <h1><Direction side={read.gist.side} /><span className="sr-only">{x.name}: </span>{read.gist.word}{read.gist.when && <small>{read.gist.when}</small>}</h1>
          <span>Our research, the same for every member</span>
        </div>
        <Picture sym={x.sym} name={x.name} past={x.past} span={SPANS[x.L.role]} now={x.now} outlook={x.outlook} about={inRange(x.outlook, x.about)} paid={x.pos?.owns ? x.pos.paid : null} item={item} store={store} canWatch={state.ready && !state.broken && !x.own} />
      </section>
      <section className="pl-points" aria-label="The points behind it">
        <div className="pl-tiles">
          {read.points.map((p) => (
            <button key={p.id} type="button" aria-pressed={p.id === point.id} onClick={() => setAt(p.id)} onMouseEnter={() => setAt(p.id)} onFocus={() => setAt(p.id)}>
              <span>{p.label}</span><b>{p.tile}</b><span className={`pl-state ${p.state}`}><i aria-hidden="true" />{WORD[p.state]}</span>{p.pic && <PointPicture row={p.pic} />}
            </button>
          ))}
        </div>
        <div className="pl-detail">
          <div><h2>{point.head}</h2>{point.brief && <p title={point.brief}>{point.brief}</p>}</div>
          <dl>{point.few.map(([k, v]) => <div key={k}><dt>{k}</dt><dd title={v}>{v}</dd></div>)}</dl>
          <div className="pl-behind">
            {point.proof && <Proof of={point.proof} />}
            {(point.rule || point.test) && <button type="button" className="link" aria-expanded={more} aria-controls="pl-more" onClick={() => setMore(!more)}>{more ? "Hide details" : "Details"}</button>}
          </div>
          {more && (point.rule || point.test) && (
            <div className="pl-why" id="pl-more">
              {point.text !== point.brief && <div><h3>In full</h3><p>{point.text}</p></div>}
              {point.used.length > 0 && point.used.some(([, v], i) => v !== point.few[i]?.[1]) && <div><h3>Every number</h3><dl>{point.used.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></div>}
              {point.rule && <div><h3>How we work it out</h3><p>{point.rule}</p></div>}
              {point.test && <div><h3>{point.proof?.kind === "record" || point.proof?.kind === "past" ? "What our tests showed" : "Good to know"}</h3><p>{point.test}</p></div>}
            </div>
          )}
        </div>
      </section>
      <Conflict x={x} />
      <SimilarPast x={x} />
      {x.own ? <section className="pl-plan one"><p>Plans are for US stocks, funds and crypto. This is your own file, so there is nothing for us to watch.</p></section>
        : <Plan x={x} item={item} state={state} store={store} look={fresh} />}
      <NotAdvice />
    </>
  );
}

function Plan({ x, item, state, store, look }: { x: Facts; item: Item | undefined; state: Snapshot; store: PlanStore; look: () => void }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [sure, setSure] = useState(false);
  const { sym, pos } = x, owns = !!pos?.owns, rows = item?.rows ?? [], can = watchable(x), name = x.fundItself ? "this fund" : shortName(x.name, sym);
  const moment: Moment = { price: x.now, owned: x.answered ? owns : null, hold_for: x.L.role };
  const live = rows.filter((r) => clean(r.kind, r.value) !== null), hits = fresh(item, rows), log = item?.log ?? null, last = lastReason(item);
  // Their answer stands on top for the rest of the day, also when they gave it from an email.
  const said = log?.findLast((e) => e.kind === "answer"), today = said && new Date(said.at).toDateString() === new Date().toDateString() ? said : null;
  const decided = !!today && log!.slice(log!.indexOf(today)).some((e) => e.kind === "decision");

  if (state.broken) return <section className="pl-plan one"><p role="alert">{state.broken}</p></section>;
  if (!state.ready) return <section className="pl-plan one" aria-busy="true"><p>Loading your plan…</p></section>;

  const has = !!(item && (item.why.trim() || rows.length));
  const head = open ? { h: "Your record", t: log === null ? "Loading…" : log.length ? "" : "Nothing here yet. Each reason and decision is kept with the day and the price." }
    : hits.length ? { h: "Time to look again", t: `${hits.map((r) => r.hit_text).join(" ")} ${item!.why.trim() ? since(x, item!.why_at) : ""}` }
      : today ? { h: "Noted", t: `You answered “${today.text}”${today.price ? ` at ${usd(today.price)}` : ""}.${item?.then_do.trim() ? ` You wrote that you will: ${item.then_do.trim()}` : ""}` }
        : live.length ? { h: "Nothing to do today", t: `${live.length === 1 ? "What" : `None of the ${live.length} things`} you asked us to watch has ${live.length === 1 ? "not " : ""}happened. ${mails(item, state) ? "We email you when it does." : "We show it here when it does."}` }
          : has ? { h: "Almost there", t: "Add one thing for us to watch. Drag the line on the picture, or pick from the list." }
            : { h: "Your plan starts here", t: `Say why you want ${name}, and what would make you look again. We never suggest a price or a reason.` };

  async function answer(a: Answer) {
    setBusy(true);
    await store.answer(sym, a, moment);
    setBusy(false);
  }
  const keep = () => void store.keepReason(sym, moment), missing = cannot(x, can, rows);
  const gain = owns && pos!.paid && pos!.shares ? (x.now - pos!.paid) * pos!.shares : null;

  return (
    <section className="pl-plan" aria-label="Your plan">
      <div className="pl-act">
        <div className="pl-row"><h2>{head.h}</h2><button type="button" className="link" aria-expanded={open} onClick={() => { setOpen(!open); void store.openLog(sym); }}>{open ? "Close" : `Your record${log?.length ? ` (${log.length})` : ""}`}</button></div>
        {head.t && <p>{head.t}</p>}
        {!open && hits.length > 0 && <>
          <b>Is your reason still true?</b>
          <div className="pl-answers">{(Object.keys(ANSWERS) as Answer[]).map((a) => <button key={a} type="button" disabled={busy} onClick={() => void answer(a)}>{ANSWERS[a]}</button>)}</div>
        </>}
        {open && !!log?.length && (
          <ul className="pl-log" tabIndex={0} aria-label="Your record, newest first">
            {log.toReversed().map((e, i) => <li key={i}><span>{day(e.at)}</span><span>{e.price ? usd(e.price) : ""}</span><span>{{ reason: "Reason: ", happened: "", answer: "Reason still true? ", decision: "You decided: ", review: "Looking back, was it true? ", again: "Would you decide the same again? " }[e.kind]}{e.text}{e.sure && ` (${SURE[e.sure].toLowerCase()})`}{e.why && `: ${e.why}`}</span></li>)}
          </ul>
        )}
        {(open || (today && !hits.length && !decided)) && (has || !!log?.length) && <>
          <Decide sym={sym} owns={owns} moment={moment} said={today?.text ?? null} known={() => knownNow(x)} state={state} store={store} done={() => setOpen(true)} />
        </>}
        <p className="pl-foot">
          {!x.answered ? "" : gain != null ? `Your ${pos!.shares!.toLocaleString("en-US", { maximumFractionDigits: 4 })} shares: ${usd(pos!.shares! * x.now, 0)}, ${usd(Math.abs(gain), 0)} ${gain < 0 ? "less" : "more"} than you paid. ` : owns ? "You own this one. " : ""}
          Other members can’t see your plan.
          {owns && !!item?.why.trim() && <button type="button" className="link" onClick={look}>Take a fresh look, without what you paid</button>}
        </p>
      </div>

      <div className="pl-words">
        <label><span className="pl-row"><b>I want to own it because</b><small>{last ? `${day(last.at)}${last.price ? `, at ${usd(last.price)}` : ""}` : ""}</small></span>
          <textarea rows={2} maxLength={2000} value={item?.why ?? ""} placeholder="Write it in your own words" onChange={(e) => store.edit(sym, { why: e.target.value })} onFocus={() => void store.openLog(sym)} onBlur={keep} /></label>
        <AlsoMentioned sym={sym} items={state.items} />
        <GrowthOdds why={item?.why ?? ""} figures={(x.info as { figures?: CompanyFigures | null } | undefined)?.figures} />
        <label><b>When something happens, I will</b>
          <textarea rows={2} maxLength={2000} value={item?.then_do ?? ""} placeholder="Decide now, while you are calm" onChange={(e) => store.edit(sym, { then_do: e.target.value })} /></label>
      </div>

      <div className="pl-watch">
        <div className="pl-row"><b>{mails(item, state) ? "Email me to look again if" : "Tell me here to look again if"}</b><small role="status">{state.save === "failed" ? state.problem : state.save === "saving" ? "Saving…" : state.save === "saved" ? "Saved" : ""}</small></div>
        {WATCHES.flatMap((w) => { const r = rows.find((q) => q.kind === w.kind); return r ? [<WatchRow key={w.kind} w={w} r={r} x={x} can={can} fresh={hits.includes(r)} set={(v) => store.watch(sym, w.kind, v)} drop={() => store.unwatch(sym, w.kind)} />] : []; })}
        <div className="pl-chips">
          {WATCHES.filter((w) => !rows.some((r) => r.kind === w.kind) && offered(w.kind, can)).map((w) => (
            <button key={w.kind} type="button" onClick={() => store.watch(sym, w.kind, w.kind === "boss" ? "yes" : "")}>+ {w.chip}</button>
          ))}
        </div>
        {missing && <small>{missing}</small>}
        {item && <p className="pl-foot">
          {state.email === false ? <span>This site does not send emails yet, so look here.</span>
            : <button type="button" className="link" onClick={() => store.edit(sym, { emails: !item.emails })}>{item.emails ? "Stop emails for this plan" : "Email me too"}</button>}
          {sure ? <span>Delete this plan and its record? <button type="button" className="link" onClick={() => { setSure(false); setOpen(false); void store.remove(sym); }}>Delete</button> <button type="button" className="link" onClick={() => setSure(false)}>Keep</button></span>
            : <button type="button" className="link" onClick={() => setSure(true)}>Delete plan</button>}
        </p>}
      </div>
    </section>
  );
}

const mails = (item: Item | undefined, state: Snapshot) => state.email !== false && item?.emails !== false;
type Can = ReturnType<typeof watchable>;
const offered = (k: WatchKind, can: Can) => (k === "sales" ? can.sales != null : k === "letter" ? !!can.letter : k === "boss" ? can.boss : k === "ask" ? can.ask : true);

/** What this stock lacks to watch, and why. */
function cannot(x: Facts, can: Can, rows: Row[]): string {
  if (x.basic) return "There is no company behind it, so there are no reports or managers to watch.";
  if (x.fundItself) return "A fund has no sales, managers or reports of its own to watch.";
  if (x.loading) return "";
  const no = [can.sales == null && !rows.some((r) => r.kind === "sales") && "its sales by quarter", !can.letter && !rows.some((r) => r.kind === "letter") && "a company letter", !can.boss && !rows.some((r) => r.kind === "boss") && "its filings"].filter(Boolean) as string[];
  return no.length ? `We don’t have ${no.length > 1 ? `${no.slice(0, -1).join(", ")} or ${no.at(-1)}` : no[0]} for this one, so we can’t watch that.` : "";
}

function WatchRow({ w, r, x, can, fresh: hit, set, drop }: { w: (typeof WATCHES)[number]; r: Row; x: Facts; can: Can; fresh: boolean; set: (v: string) => void; drop: () => void }) {
  const v = clean(r.kind, r.value), n = Number(v), isPrice = r.kind === "below" || r.kind === "above", ny = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const now = r.kind === "sales" && can.sales != null ? `now ${can.sales.toFixed(1)}%` : r.kind === "letter" && can.letter ? `now ${can.letter}` : "";
  const already = v !== null && (r.kind === "below" ? n >= x.now : r.kind === "above" ? n <= x.now : r.kind === "letter" ? !!can.letter && can.letter >= v : r.kind === "date" && v <= ny);
  const told = r.hit_at ? `happened ${day(r.hit_at)}` : v === null ? now || "fill this in" : already ? "already true today"
    : isPrice ? `${part(n / x.now - 1)} away${x.outlook?.low != null && n > x.outlook.low && n < x.outlook.high! ? ", within range" : ""}` : r.kind === "ask" ? (can.next ? `next: ${day(can.next)}` : "") : now;
  const shared = { "aria-label": w.before, value: r.value, className: `w-${r.kind}` };
  return (
    <div className="pl-item">
      <span>{w.before}</span>
      {r.kind === "letter" ? <select {...shared} onChange={(e) => set(e.target.value)}><option value="">pick</option>{["C", "D", "E"].map((l) => <option key={l}>{l}</option>)}</select>
        : r.kind === "date" ? <input {...shared} type="date" onChange={(e) => set(e.target.value)} />
          : r.kind !== "boss" && <input {...shared} type="text" inputMode={r.kind === "ask" ? "text" : "decimal"} maxLength={r.kind === "ask" ? 300 : 12} placeholder={r.kind === "ask" ? "your question" : r.kind === "sales" ? "0" : "price"} onChange={(e) => set(e.target.value)} />}
      {w.after && <span>{w.after}</span>}
      <small className={hit || already ? "hot" : ""}>{told}</small>
      <button type="button" onClick={drop} aria-label={`Stop watching: ${w.before}`}>×</button>
    </div>
  );
}

/** The stocks they own or have a plan for, and where each plan stands. */
export function PlanStrip({ owned, state, current, open }: { owned: string[]; state: Snapshot; current: string; open: (sym: string) => void }) {
  const list = [...new Set([...owned, ...Object.keys(state.items)])].map((s) => ({ s, k: standing(state.items[s], state.items[s]?.rows ?? []) }));
  if (!state.ready || state.broken || !list.length) return null;
  list.sort((a, b) => Number(b.k === "look") - Number(a.k === "look") || a.s.localeCompare(b.s));
  return (
    <div className="pl-strip" role="group" aria-label="Your stocks and plans">
      {list.map(({ s, k }) => <button key={s} type="button" aria-pressed={s === current} onClick={() => open(s)}><b>{s}</b><span className={k} title={STAND[k]}><i aria-hidden="true" />{k === "none" ? <span className="sr-only">{STAND[k]}</span> : STAND[k]}</span></button>)}
    </div>
  );
}

/** The prices a plan watches, as lines for the big chart. */
export const planMarks = (item: Item | undefined) => (item?.rows ?? []).flatMap((r) => { const v = (r.kind === "below" || r.kind === "above") && clean(r.kind, r.value); return v ? [{ price: Number(v), title: `look again ${r.kind}` }] : []; });
