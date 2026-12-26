import type { Proof as Kind } from "@/lib/chart-rules/means";

// What stands behind a line, as a small picture with a few words: ten balls for how often it was right in our
// tests, a stamped page for published facts, a clock turned back for what only describes the past.

export function Proof({ of }: { of: Kind }) {
  return (
    <div className={`pl-proof ${of.kind}`}>
      {of.kind === "record" ? <span className="balls" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <i key={i} className={i < (of.n ?? 0) ? "on" : ""} />)}</span> : (
        <svg viewBox="0 0 40 40" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {of.kind === "fact" ? <><path d="M20 35H7V4h15l8 8v6" /><path d="M13 14h8M13 21h6" /><circle cx="29" cy="28" r="8" /><path d="m25 28 3 3 5-6" /></>
            : of.kind === "past" ? <><path d="M7 14A15 15 0 1 1 5 21" /><path d="M5 6v9h9" /><path d="M20 12v9l6 4" /></>
              : <circle cx="20" cy="20" r="14" strokeDasharray="5 6" />}
        </svg>
      )}
      <b>{of.word}</b>
      {of.sub && <small>{of.sub}</small>}
    </div>
  );
}
