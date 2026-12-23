"use client";

import { useCallback, useRef, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";

/** One tab: its name, and its answer in a few words under it. */
export type Tab<T extends string> = { id: T; name: string; says?: ReactNode; tone?: string };

const CHANGED = "sf-tab";
const subscribe = (fn: () => void) => {
  addEventListener("hashchange", fn); addEventListener(CHANGED, fn);
  return () => { removeEventListener("hashchange", fn); removeEventListener(CHANGED, fn); };
};

/** Which tab is open. It is kept after the # in the address, so coming back to the page opens the same one. */
export function useTab<T extends string>(ids: readonly T[]): [T, (id: T) => void] {
  const hash = useSyncExternalStore(subscribe, () => location.hash.slice(1), () => "");
  const open = useCallback((id: T) => { history.replaceState(history.state, "", `#${id}`); dispatchEvent(new Event(CHANGED)); }, []);
  return [ids.find((id) => id === hash) ?? ids[0], open];
}

/** The look is .tabs in globals.css, shared with /charts. The panel is an element with id `panel-…` and role tabpanel. */
export function Tabs<T extends string>({ label, tabs, open, onOpen }: { label: string; tabs: Tab<T>[]; open: T; onOpen: (id: T) => void }) {
  const bar = useRef<HTMLDivElement>(null);
  function show(id: T, focus?: boolean) {
    onOpen(id);
    const b = bar.current!, t = b.querySelector<HTMLElement>(`#tab-${id}`)!, left = t.offsetLeft - b.offsetLeft, top = b.getBoundingClientRect().top;
    if (left < b.scrollLeft || left + t.offsetWidth > b.scrollLeft + b.clientWidth) b.scrollLeft = left - 24;
    if (top < 0 || top > innerHeight * 0.55) b.scrollIntoView({ block: "start" });
    if (focus) t.focus({ preventScroll: true });
  }
  function key(e: KeyboardEvent) {
    const i = tabs.findIndex((t) => t.id === open), n = tabs.length;
    const to = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key];
    if (to != null) { e.preventDefault(); show(tabs[to].id, true); }
  }
  return (
    <div className="tabs" role="tablist" aria-label={label} ref={bar} onKeyDown={key}>
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" id={`tab-${t.id}`} aria-controls={`panel-${t.id}`} aria-selected={t.id === open} tabIndex={t.id === open ? 0 : -1} onClick={() => show(t.id)}>
          <span>{t.name}</span><b className={t.tone}>{t.says}</b>
        </button>
      ))}
    </div>
  );
}
