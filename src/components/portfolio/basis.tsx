import type { ReactNode } from "react";
import { HOLD } from "@/lib/chart-rules/plain";
import type { RoleId } from "@/lib/hold";
import type { LookBack } from "@/lib/look-back";
import styles from "./decisions.module.css";

// Two kinds of evidence, never mixed: decisions a member recorded when they made them, and trades from a report,
// for which we rebuild the day. A full dot was saved at the time, an empty dashed one was not.

export type Kind = "recorded" | "rebuilt";
const NAME: Record<Kind, string> = { recorded: "Recorded then", rebuilt: "Rebuilt later" };

export const Tag = ({ kind }: { kind: Kind }) => <span className={`${styles.tag} ${styles[kind]}`}><i aria-hidden="true" />{NAME[kind]}</span>;

const HEAD: Record<Kind, { title: string; marks: [string, string][]; use: string }> = {
  recorded: { title: "Decisions you recorded", marks: [["Your reason", "saved then"], ["Your time frame", "saved then"], ["What was known", "saved then"]], use: "The better one to judge by." },
  rebuilt: { title: "Trades from your report", marks: [["Your reason", "not known"], ["Your time frame", "your setting today"], ["What was known", "rebuilt from public records"]], use: "Good to learn from, not to judge by." },
};

export function Part({ kind, children }: { kind: Kind; children: ReactNode }) {
  const h = HEAD[kind];
  return (
    <div className={`${styles.part} ${styles[kind]}`} role="region" aria-label={h.title}>
      <header>
        <div><h2>{h.title}</h2><Tag kind={kind} /></div>
        <ul>{h.marks.map(([what, how]) => <li key={what}><i aria-hidden="true" /><span><b>{what}</b> {how}</span></li>)}</ul>
        <p>{h.use}</p>
      </header>
      {children}
    </div>
  );
}

const frame = (hold: string | null) => (hold && Object.hasOwn(HOLD, hold) ? HOLD[hold as RoleId] : null);

/** What a recorded decision lacks, so that it does not pass for a complete one. */
export function Lacks({ x }: { x: LookBack }) {
  const lacks = [!x.reason && "your reason", !frame(x.hold) && "your time frame, so we used months", !x.known && "what was known"].filter(Boolean);
  return lacks.length ? <p className={styles.lacks}><i aria-hidden="true" />Not saved then: {lacks.join("; ")}.</p> : null;
}

/** What we do not know about a trade from a report. */
export const Unknown = ({ hold }: { hold: RoleId }) => <ul className={styles.unknown}><li><i aria-hidden="true" />Your reason then: not known</li><li><i aria-hidden="true" />Time frame: {frame(hold)}, your setting today</li></ul>;
