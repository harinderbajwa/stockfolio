"use client";

import { useEffect, useId, useRef, useState, type PointerEvent } from "react";

export type Tip = { means: string; /** "" when we only explain */ todo: string; /** what to do in a few words, always shown */ short?: string };

/**
 * Explains something in plain words without adding text to the page. With a mouse it opens
 * when they point at `area`; on a phone or with a keyboard, with the question mark in `ask`.
 * Put `ask` inside a parent that is position: relative, and never inside a link.
 * With a `heading`, the box is a fixed width and starts with it; without, it is as wide as the parent.
 */
export function useTip(label: string, tip: Tip | null, heading?: string) {
  const [over, setOver] = useState(false);
  const [pinned, setPinned] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const id = useId();
  const shown = !!tip && (over || pinned);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!shown) return;
    const close = () => { setOver(false); setPinned(false); };
    const outside = (e: Event) => { if (!button.current?.contains(e.target as Node)) close(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", esc); };
  }, [shown]);

  // A short wait before closing lets the pointer cross the gap to the question mark or the box.
  const area = {
    onPointerEnter: (e: PointerEvent) => { if (e.pointerType === "mouse") { clearTimeout(timer.current); setOver(true); } },
    onPointerLeave: () => { clearTimeout(timer.current); timer.current = setTimeout(() => setOver(false), 120); },
  };
  const ask = tip && (
    <>
      <button ref={button} type="button" className="ask" aria-label={`What does this mean? ${label}`} aria-expanded={shown} aria-controls={id} onClick={() => setPinned(!pinned)} {...area}>
        <span aria-hidden="true">?</span>
      </button>
      <div id={id} role="status" {...area}>
        {shown && (
          <div className={`tipbox ${heading ? "rowtip" : ""}`}>
            {heading && <p><b>{heading}</b></p>}
            <p><b>What it means</b>{tip.means}</p>
            {tip.todo && <p><b>What you can do</b>{tip.todo}</p>}
          </div>
        )}
      </div>
    </>
  );
  return { area, ask };
}
