"use client";

import Image, { type StaticImageData } from "next/image";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import styles from "../home.module.css";

/** Kept for this browser session: where the film was, and what the visitor chose. */
const KEY = "sf_film";
type Kept = { at: number; ended: boolean; /** they pressed pause */ stopped: boolean; /** they turned the sound off */ quiet: boolean };
const FRESH: Kept = { at: 0, ended: false, stopped: false, quiet: false };
function kept(): Kept {
  try { return { ...FRESH, ...JSON.parse(sessionStorage.getItem(KEY) ?? "{}") }; } catch { return FRESH; }
}
function keep(change: Partial<Kept>) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ ...kept(), ...change })); } catch { /* private windows may refuse; then it starts from the beginning */ }
}

/** Starts when this much of the film is on the screen, and stops when less than the second is left of it. */
const START = 0.55, STOP = 0.15;

/**
 * The film about the app. It plays while it is on the screen, stops when it is scrolled away, and goes on from there.
 * Browsers allow sound only after a click, a tap or a key, and scrolling is none of these. So it tries with sound, and
 * otherwise plays silently with captions until the visitor clicks or taps anywhere. Made by scripts/home-film.
 * @param dark the seconds from and to which the picture is dark, so that the page around it can follow
 */
export function Film({ poster, dark }: { poster: StaticImageData; dark: [from: number, to: number][] }) {
  const video = useRef<HTMLVideoElement>(null), box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"waiting" | "playing" | "stopped" | "ended">("waiting");
  const [silent, setSilent] = useState(false);
  const [night, setNight] = useState(true);
  /** The browser doesn't let it start by itself, or the visitor asked for less motion or less data. */
  const [ask, setAsk] = useState(false);

  /** Captions stand in for the voice. */
  function hush(on: boolean) {
    const v = video.current;
    if (!v) return;
    v.muted = on;
    for (const t of v.textTracks) t.mode = on ? "showing" : "hidden";
    setSilent(on);
  }

  async function start() {
    const v = video.current;
    if (!v) return;
    hush(kept().quiet);
    try {
      await v.play();
    } catch (e) {
      if ((e as Error).name !== "NotAllowedError") return; // scrolled away before it began
      hush(true);
      await v.play().catch((again: Error) => { if (again.name === "NotAllowedError") setAsk(true); });
    }
  }

  const begin = useEffectEvent(() => { void start(); });
  const speak = useEffectEvent(() => hush(false));
  useEffect(() => {
    const v = video.current, el = box.current;
    if (!v || !el) return;
    let seen = false; // enough of it is on the screen
    const saver = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    const byHand = matchMedia("(prefers-reduced-motion: reduce)").matches || !!saver;

    const go = () => {
      const k = kept();
      if (!seen || document.hidden || k.stopped || k.ended) return;
      if (byHand && v.played.length === 0) setAsk(true); else begin();
    };
    const place = () => {
      const k = kept();
      if (k.at > 0) v.currentTime = k.ended ? Math.max(0, v.duration - 0.05) : k.at;
      if (k.ended) setState("ended"); else if (k.stopped) setState("stopped");
    };
    if (v.readyState >= 1) place(); else v.addEventListener("loadedmetadata", place, { once: true });

    const near = new IntersectionObserver(([e]) => { if (e.isIntersecting) { v.preload = "auto"; near.disconnect(); } }, { rootMargin: "100% 0px" });
    const view = new IntersectionObserver(([e]) => {
      if (e.intersectionRatio >= START && !seen) { seen = true; go(); }
      else if (e.intersectionRatio < STOP && seen) { seen = false; v.pause(); }
    }, { threshold: [0, STOP, START] });
    near.observe(el);
    view.observe(el);

    const tab = () => { if (document.hidden) v.pause(); else go(); };
    const leave = () => { if (!v.ended && v.currentTime > 0) keep({ at: v.currentTime }); };
    // The first click, tap or key while it plays silently brings the sound, unless it was meant for a link or a button.
    const touch = (e: Event) => {
      if (!seen || v.paused || !v.muted || kept().quiet) return;
      if (e instanceof KeyboardEvent && ["Escape", "Tab", "Shift", "Control", "Alt", "Meta"].includes(e.key)) return;
      if (e.target instanceof Element && e.target.closest("a, button, summary, input")) return;
      if (navigator.userActivation && !navigator.userActivation.isActive) return;
      speak();
    };
    document.addEventListener("visibilitychange", tab);
    window.addEventListener("pagehide", leave);
    for (const kind of ["click", "pointerup", "keydown"]) document.addEventListener(kind, touch);
    return () => {
      leave();
      near.disconnect();
      view.disconnect();
      v.removeEventListener("loadedmetadata", place);
      document.removeEventListener("visibilitychange", tab);
      window.removeEventListener("pagehide", leave);
      for (const kind of ["click", "pointerup", "keydown"]) document.removeEventListener(kind, touch);
    };
  }, []);

  function toggle() {
    const v = video.current;
    if (!v) return;
    if (!v.paused) { keep({ stopped: true, at: v.currentTime }); setState("stopped"); v.pause(); return; }
    if (v.ended || kept().ended) v.currentTime = 0;
    keep({ stopped: false, ended: false });
    setAsk(false);
    void start();
  }
  function sound() {
    const on = !silent;
    keep({ quiet: on });
    hush(on);
  }

  const word = state === "ended" ? "Watch again" : state === "stopped" ? "Play" : "Pause";
  return (
    <div ref={box} className={styles.stage} data-night={night && !ask ? "" : undefined}>
      <div className={styles.frame}>
        <video
          ref={video}
          src="/film/home.mp4"
          preload="none"
          playsInline
          aria-label="Film about Stockfolio"
          onPlaying={() => { setState("playing"); setAsk(false); }}
          onPause={(e) => { if (!e.currentTarget.ended) keep({ at: e.currentTarget.currentTime }); }}
          onEnded={() => { keep({ ended: true, at: 0.01 }); setState("ended"); }}
          onTimeUpdate={(e) => {
            const t = e.currentTarget.currentTime;
            setNight(dark.some(([a, b]) => t >= a && t < b));
            if (!e.currentTarget.paused) keep({ at: t });
          }}
        >
          <track kind="captions" src="/film/home.vtt" srcLang="en" label="English" />
        </video>
        {ask && (
          <button type="button" className={styles.play} onClick={toggle}>
            <Image src={poster} alt="" sizes="100vw" />
            <span>Watch the film</span>
          </button>
        )}
        {!ask && state !== "waiting" && (
          <div className={styles.knobs}>
            {state !== "ended" && <button type="button" className={silent ? styles.loud : undefined} onClick={sound}>{silent ? "Turn sound on" : "Sound off"}</button>}
            <button type="button" onClick={toggle}>{word}</button>
          </div>
        )}
      </div>
    </div>
  );
}
