"use client";

import { useEffect, useRef, useState } from "react";
import { AUTO, THEMES, THEME_COOKIE, type Theme } from "@/lib/themes";

/** Saved in a cookie so the server can paint the right colors on the first load. */
function applyTheme(id: string) {
  const root = document.documentElement;
  if (id === AUTO) delete root.dataset.theme;
  else root.dataset.theme = id;
  document.cookie = `${THEME_COOKIE}=${id};path=/;max-age=31536000;samesite=lax`;
}

export function ThemePicker({ initial }: { initial: string }) {
  const [theme, setTheme] = useState(initial);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", esc); };
  }, [open]);

  const option = (t: Theme) => (
    <label key={t.id} className="theme" title={t.note}>
      <input type="radio" name="theme" value={t.id} checked={theme === t.id} onChange={() => { setTheme(t.id); applyTheme(t.id); }} />
      <span className="swatch" data-theme={t.id} aria-hidden="true"><i /><i /><i /></span>
      <span>{t.name}</span>
      {t.note && <span className="sr-only">{t.note}</span>}
    </label>
  );

  return (
    <div className="themes" ref={box}>
      <button type="button" ref={button} aria-expanded={open} aria-controls="theme-panel" onClick={() => setOpen(!open)}>
        <span className="dots" aria-hidden="true"><i /><i /><i /></span><span className="word">Colors</span>
      </button>
      {open && (
        <div className="themepanel" id="theme-panel" role="radiogroup" aria-label="Color theme">
          {option({ id: AUTO, name: "Match my device", dark: false })}
          <p>Light</p>
          <div className="themegrid">{THEMES.filter((t) => !t.dark).map(option)}</div>
          <p>Dark</p>
          <div className="themegrid">{THEMES.filter((t) => t.dark).map(option)}</div>
          <small>Clear day and Clear night use blue and orange instead of green and red, which is easier to tell apart with color blindness.</small>
        </div>
      )}
    </div>
  );
}
