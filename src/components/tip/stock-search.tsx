"use client";

import { useRef, useState, type KeyboardEvent } from "react";

export type Found = { s: string; n: string; x?: string };

/** A box to find a stock by its name or ticker. Arrow keys and Enter pick; Enter on plain text sends the form. */
export function StockSearch({ value, type, pick }: { value: string; type: (text: string) => void; pick: (symbol: string) => void }) {
  const [found, setFound] = useState<Found[]>([]), [at, setAt] = useState(-1);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined), last = useRef(0);

  const close = () => { last.current++; clearTimeout(timer.current); setFound([]); setAt(-1); };
  const choose = (s: string) => { close(); pick(s); };
  function change(text: string) {
    type(text);
    clearTimeout(timer.current);
    const q = text.trim(), my = ++last.current;
    if (!q) return close();
    timer.current = setTimeout(async () => {
      const list: Found[] = await fetch(`/api/search?q=${encodeURIComponent(q)}`).then((r) => (r.ok ? r.json() : [])).catch(() => []);
      if (my !== last.current) return;
      setFound(list.slice(0, 6));
      setAt(-1);
    }, 180);
  }
  function key(e: KeyboardEvent) {
    if (e.key === "Escape") close();
    else if (e.key === "Enter") { if (at >= 0) { e.preventDefault(); choose(found[at].s); } else close(); }
    else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && found.length) {
      e.preventDefault();
      const n = found.length + 1; // the extra place is what was typed
      setAt((i) => ((i + 1 + (e.key === "ArrowDown" ? 1 : -1) + n) % n) - 1);
    }
  }

  return (
    <span data-search>
      <input role="combobox" aria-expanded={found.length > 0} aria-controls="tip-found" aria-autocomplete="list" aria-activedescendant={at >= 0 ? `tip-found-${at}` : undefined}
        autoComplete="off" spellCheck={false} maxLength={40} placeholder="Company or ticker" value={value}
        onChange={(e) => change(e.target.value)} onKeyDown={key} onBlur={close} onFocus={(e) => e.target.select()} />
      <ul id="tip-found" role="listbox" aria-label="Matching stocks" hidden={!found.length}>
        {found.map((m, i) => (
          <li key={m.s} id={`tip-found-${i}`} role="option" aria-selected={i === at} onMouseDown={(e) => { e.preventDefault(); choose(m.s); }}><b>{m.s}</b> <span>{m.n}</span></li>
        ))}
      </ul>
    </span>
  );
}
