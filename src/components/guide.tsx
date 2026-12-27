"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type RefObject } from "react";
import { chaptersOf, stepsFor, whereTo, type Offered, type Step } from "@/lib/guide.mjs";
import { createClient } from "@/lib/supabase/client";
import styles from "./guide.module.css";

// The guide for new members: a small card with one step at a time, and a frame around the real thing it is
// about. The page stays usable, so they can do each step right away. The steps are in lib/guide.mjs.

const OPEN = "sf-guide";
const NAMES: Record<string, string> = { "/charts": "Charts", "/portfolio": "Portfolio", "/events": "Events", "/scorecard": "Scorecard", "/account": "Account", "/admin": "Admin" };
const TOP = 72, EDGE = 6;
/** How long a part may take to load before we say it is not there. Charts reads several sources. */
const patience = (page?: string) => (page === "/charts" ? 9000 : 3500);

/** In the menu. The card itself is outside the menu, so that nothing cuts it off. */
export function GuideButton() {
  return (
    <button type="button" title="Show me around" onClick={() => dispatchEvent(new Event(OPEN))}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M15.5 8.5l-2 5-5 2 2-5z" /></svg>
      <span>Guide</span>
    </button>
  );
}

const shown = (el: Element | null): el is HTMLElement => !!el && el.getClientRects().length > 0 && el.getBoundingClientRect().height > 0;
/** The first of the listed parts that is on the page. */
const find = (at?: string) => at?.split(",").map((s) => document.querySelector(s.trim())).find(shown);

export function Guide({ kept, offered }: { kept: string | null; offered: Offered }) {
  const steps = stepsFor(offered), chapters = chaptersOf(steps);
  const [first] = useState(() => whereTo(kept, steps));
  const [open, setOpen] = useState(first.open), [at, setAt] = useState(first.at), [list, setList] = useState(false), [failed, setFailed] = useState(false), [gone, setGone] = useState("");
  const path = usePathname(), router = useRouter(), [moving, move] = useTransition();
  const card = useRef<HTMLElement>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined), done = useRef(first.done);
  const step = steps[Math.min(at, steps.length - 1)], last = at >= steps.length - 1, here = !step.page || step.page === path;
  const chapter = chapters.find((c) => at >= c.from && at <= c.to) ?? chapters[0];
  // Someone who came by an invite first picks a password.
  const show = open && !path.startsWith("/account/password");

  /** Kept with the account, so the guide goes on where they stopped, also on another device. */
  const keep = (guide: string, wait = 0) => {
    if (done.current) return; // seen to the end, so it never opens by itself again
    done.current = guide === "done";
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      createClient().auth.updateUser({ data: { guide } }).then(({ error }) => setFailed(!!error), () => setFailed(true));
    }, wait);
  };
  const go = (to: number) => {
    const next = steps[to];
    setAt(to); setList(false); keep(`at:${next.id}`, 800);
    if (next.page && next.page !== path) move(() => router.push(next.page!));
  };

  useEffect(() => {
    const show = () => { setOpen(true); setList(done.current); }; // whoever saw it all picks a chapter
    addEventListener(OPEN, show);
    return () => removeEventListener(OPEN, show);
  }, []);

  if (!show) return null;
  const later = () => { setOpen(false); keep(`later:${step.id}`); }, finish = () => { setOpen(false); setAt(0); keep("done"); };
  return (
    <>
      {here && step.at && <Frame key={step.id} step={step} card={card} tell={(there) => setGone(there ? "" : step.id)} />}
      <aside ref={card} className={styles.card} aria-label="Guide">
        <div className={styles.head}>
          <button type="button" aria-expanded={list} aria-controls="guide-list" onClick={() => setList(!list)}>{chapter.name} <span aria-hidden="true">{list ? "▾" : "▴"}</span></button>
          <span>{at + 1} of {steps.length}</span>
          <button type="button" title="Go on another time" onClick={later}>Later</button>
        </div>
        <div className={styles.way} aria-hidden="true"><i style={{ width: `${(100 * at) / (steps.length - 1)}%` }} /><b className="ball" style={{ left: `${(100 * at) / (steps.length - 1)}%` }} /></div>
        {list ? (
          <ol id="guide-list" className={styles.list}>
            {chapters.map((c) => <li key={c.name}><button type="button" aria-current={c === chapter ? "step" : undefined} onClick={() => go(c.from)}>{c.name}<small>{at > c.to ? "Seen" : c.to > c.from ? `${c.to - c.from + 1} steps` : ""}</small></button></li>)}
          </ol>
        ) : <>
        <div aria-live="polite" className={styles.say}>
          <h2>{step.title}</h2>
          <p>{step.text}</p>
          {gone === step.id && here ? <p className={styles.away}>{step.without ?? "This part is not here right now."}</p> : step.act && <p className={styles.act}>{step.act}</p>}
          {!here && !moving && <p className={styles.away}>This step is on {NAMES[step.page!]}. <button type="button" className="link" onClick={() => go(at)}>Go there</button></p>}
        </div>
        {failed && <p className={styles.away} role="alert">Your place could not be saved.</p>}
        <div className={styles.foot}>
          {at > 0 && <button type="button" onClick={() => go(at - 1)}>Back</button>}
          <button type="button" className="primary" onClick={() => (last ? finish() : go(at + 1))}>{last ? "Finish" : at === 0 ? "Start" : "Next"}</button>
        </div>
        </>}
      </aside>
    </>
  );
}

/**
 * The frame around the part a step is about. It follows the part while the page loads, scrolls or changes, and
 * the rest of the page is a little darker until they start doing something.
 */
function Frame({ step, card, tell }: { step: Step; card: RefObject<HTMLElement | null>; tell: (there: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null), [busy, setBusy] = useState(false), said = useRef(tell);
  useEffect(() => { said.current = tell; });
  useEffect(() => {
    const from = performance.now(), looks = [0, 500, 1200, 2500, 4500]; // the page moves while it loads, so look again
    let frame = 0, found = 0, opened = false, theirs = false, told = false;
    const phone = matchMedia("(max-width: 860px)").matches;

    /** Brings the part into view, clear of the card. */
    function bring(el: HTMLElement) {
      const tab = step.open ? document.querySelector(step.open) : null, r = el.getBoundingClientRect(), c = card.current?.getBoundingClientRect();
      const end = phone && c ? c.top : innerHeight, bar = shown(tab) ? tab.getBoundingClientRect().top : r.top;
      // With its tab in view too, unless the part is too far below it.
      const top = bar < r.top && r.top - bar + Math.min(r.height, 160) < end - TOP ? bar : r.top;
      const under = !!c && !phone && r.right > c.left && r.bottom > c.top && r.top < c.bottom;
      if (top >= 0 && r.bottom <= end && !under) return;
      if (getComputedStyle(el.closest("header") ?? el).position === "fixed") return;
      const room = Math.max(phone ? 16 : TOP, Math.min(TOP, (end - r.height) / 2));
      if (Math.abs(top - room) > 8) scrollTo({ top: scrollY + top - room });
    }
    function look(now: number) {
      frame = requestAnimationFrame(look);
      const opener = !opened && step.open ? document.querySelector<HTMLElement>(step.open) : null;
      if (shown(opener)) { opened = true; if (opener.getAttribute("aria-selected") !== "true") opener.click(); }
      const part = find(step.at), other = part ? undefined : find(step.instead), el = part ?? other, b = box.current;
      if (!b) return;
      if (!el) {
        b.hidden = true;
        if (!found && !told && now - from > patience(step.page)) { told = true; said.current(false); }
        return;
      }
      if (told !== !!other) { told = !!other; said.current(!told); if (part && found) { found = 0; theirs = false; looks.splice(0, 9, 0, 800); } }
      if (!found) found = now;
      if (!theirs && looks.length && now - found >= looks[0]) { looks.shift(); bring(el); }
      const r = el.getBoundingClientRect(), left = Math.max(2, r.left - EDGE), top = Math.max(2, r.top - EDGE);
      const right = Math.min(document.documentElement.clientWidth - 2, r.right + EDGE), bottom = Math.min((phone && card.current?.getBoundingClientRect().top || innerHeight) - 2, r.bottom + EDGE);
      b.hidden = right <= left || bottom <= top;
      const css = `left:${left}px;top:${top}px;width:${right - left}px;height:${bottom - top}px`;
      if (b.style.cssText !== css) b.style.cssText = css;
    }
    const mine = (e: Event) => { if (card.current?.contains(e.target as Node) || !e.isTrusted) return; theirs = true; if (e.type !== "wheel" && e.type !== "touchmove") setBusy(true); };
    const kinds = ["pointerdown", "wheel", "touchmove", "keydown"];
    kinds.forEach((k) => addEventListener(k, mine, { capture: true, passive: true }));
    frame = requestAnimationFrame(look);
    return () => { cancelAnimationFrame(frame); kinds.forEach((k) => removeEventListener(k, mine, { capture: true })); };
  }, [step, card]);
  return <div ref={box} hidden className={`${styles.frame} ${busy ? "" : styles.dim}`} aria-hidden="true" />;
}
