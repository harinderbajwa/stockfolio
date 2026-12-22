"use client";

import { useActionState, useState } from "react";
import { JOBS } from "@/lib/chart-rules/catalog";
import type { RoleId } from "@/lib/hold";
import type { Review, RuleSection, RuleView } from "@/lib/rule-reviews";
import { saveReview } from "./actions";
import styles from "./rules.module.css";

export type Holding = { id: RoleId; name: string; charts: string[][] };
type Steps = Record<"direction" | "price" | "moment" | "risk" | "signal", Record<RoleId, number>>;
type Status = "new" | "changed" | "done";

const STEP_ROWS: [keyof Steps, string][] = [
  ["direction", "Stopped: no clear direction"],
  ["price", "Stopped: not a good price"],
  ["moment", "Stopped: not the right moment"],
  ["risk", "Stopped: not worth the risk"],
  ["signal", "Became a signal"],
];

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });

const statusOf = (r: RuleView, v: Review | undefined): Status => (!v?.reviewedAt ? "new" : v.version === r.version ? "done" : "changed");

export function RulesBrowser({ sections, reviews, holdings, steps, measured }: {
  sections: RuleSection[]; reviews: Record<string, Review> | null; holdings: Holding[]; steps: Steps; measured: string;
}) {
  const [hold, setHold] = useState<RoleId | null>(null);
  const [show, setShow] = useState<"all" | "todo" | "notes">("all");
  const all = sections.flatMap((s) => s.groups.flatMap((g) => g.rules));
  const done = all.filter((r) => statusOf(r, reviews?.[r.id]) === "done").length;
  const changed = all.filter((r) => statusOf(r, reviews?.[r.id]) === "changed").length;
  const visible = (r: RuleView) =>
    (!hold || r.holds.includes(hold)) &&
    (show === "all" || (show === "todo" ? statusOf(r, reviews?.[r.id]) !== "done" : !!reviews?.[r.id]?.note));
  const count = all.filter(visible).length;
  const holdName = holdings.find((h) => h.id === hold)?.name;

  return (
    <>
      <div className={styles.filters}>
        <div role="group" aria-label="Holding time">
          <span className="muted">Holding time</span>
          <button type="button" aria-pressed={!hold} onClick={() => setHold(null)}>All</button>
          {holdings.map((h) => <button key={h.id} type="button" aria-pressed={hold === h.id} onClick={() => setHold(h.id)}>{h.name}</button>)}
        </div>
        {reviews && (
          <div role="group" aria-label="Your reviews">
            <span className="muted">Show</span>
            <button type="button" aria-pressed={show === "all"} onClick={() => setShow("all")}>All rules</button>
            <button type="button" aria-pressed={show === "todo"} onClick={() => setShow("todo")}>Still to review</button>
            <button type="button" aria-pressed={show === "notes"} onClick={() => setShow("notes")}>With a note</button>
          </div>
        )}
        <p role="status">
          {hold || show !== "all" ? `Showing ${count} of ${all.length} rules${hold ? ` that matter when holding for: ${holdName!.toLowerCase()}` : ""}.` : `${all.length} rules.`}
          {reviews && ` ${done} reviewed${changed ? `, ${changed} changed since your review` : ""}.`}
        </p>
      </div>

      <section className={styles.overview} aria-labelledby="overview" data-part="Overview">
        <h2 id="overview">What stops a signal, by holding time</h2>
        <p className="muted">Out of 100 past checks. Every holding time uses the same rules, so the numbers are close. What changes is the charts they read.</p>
        <div className={styles.scroll}>
          <table>
            <thead>
              <tr><th scope="col"><span className="sr-only">Result</span></th>{holdings.map((h) => <th key={h.id} scope="col" data-on={hold === h.id || undefined}>{h.name}</th>)}</tr>
            </thead>
            <tbody>
              {STEP_ROWS.map(([k, label]) => (
                <tr key={k} className={k === "signal" ? styles.total : undefined}>
                  <th scope="row">{label}</th>
                  {holdings.map((h) => <td key={h.id} data-on={hold === h.id || undefined}>{steps[k][h.id]}</td>)}
                </tr>
              ))}
              {holdings[0].charts.map(([view], i) => (
                <tr key={view} className={styles.chart}>
                  <th scope="row">{view} chart</th>
                  {holdings.map((h) => <td key={h.id} data-on={hold === h.id || undefined}>{h.charts[i][1]}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={`muted ${styles.small}`}>Measured {measured} on 50 large US stocks and two funds. It shows how often a step stops a signal, not whether that made money. Rounded, so a column may not add up to exactly 100.</p>
      </section>

      {sections.map((s) => {
        const groups = s.groups.map((g) => ({ ...g, rules: g.rules.filter(visible) })).filter((g) => g.rules.length);
        if (!groups.length) return null;
        return (
          <section key={s.id} className={styles.section} aria-labelledby={`s-${s.id}`} data-part={s.title}>
            <h2 id={`s-${s.id}`}>{s.title}</h2>
            <p className="muted">{s.intro}</p>
            {groups.map((g) => (
              <div key={g.title}>
                <h3>{g.title}</h3>
                <ul className={styles.rules}>
                  {g.rules.map((r) => <Rule key={r.id} r={r} section={s.id} review={reviews?.[r.id]} canReview={!!reviews} holdings={holdings} hold={hold} />)}
                </ul>
              </div>
            ))}
          </section>
        );
      })}
      {!count && <p className="notice">No rules match. Pick another holding time or show all rules.</p>}
    </>
  );
}

function Rule({ r, section, review, canReview, holdings, hold }: {
  r: RuleView; section: string; review: Review | undefined; canReview: boolean; holdings: Holding[]; hold: RoleId | null;
}) {
  const status = statusOf(r, review);
  const every = r.holds.length === holdings.length;
  const fits = every ? "All holding times" : r.holds.map((h) => holdings.find((x) => x.id === h)!.name).join(", ");
  return (
    <li>
      <details>
        <summary>
          <span className={styles.name}><b>{r.name}</b>{canReview && status !== "new" && <span className={status === "done" ? "pos" : styles.changed}>{status === "done" ? "✓ Reviewed" : "Changed since your review"}</span>}{review?.note && <span className="muted">Has a note</span>}</span>
          <span className={styles.does}>{r.does}</span>
          <span className={styles.tags}>
            <span>{r.job === "points" ? `Adds ${r.points} ${r.points === 1 ? "point" : "points"}` : JOBS[r.job]}</span>
            <span>{fits}</span>
            {section !== "health" && r.points != null && <span>Also in the health check</span>}
          </span>
        </summary>
        <div className={styles.body}>
          <div>
            {(r.measured || r.health || r.why) && (
              <>
                <h4>How much it matters</h4>
                {r.measured && (
                  <>
                    <p>{r.measured.what}, out of 100 past checks:</p>
                    <Quad values={r.measured} holdings={holdings} hold={hold} />
                  </>
                )}
                {r.why && <p>{section === "off" ? "Would fit" : "Says most about"} {fits.toLowerCase()}. {r.why}</p>}
                {r.health && (
                  <>
                    <p>In the health check it adds or takes away {r.points} {r.points === 1 ? "point" : "points"}. Out of 100 past checks, this many would have a different answer without it:</p>
                    <Quad values={r.health} holdings={holdings} hold={hold} />
                  </>
                )}
              </>
            )}
            {r.numbers.length > 0 && (
              <>
                <h4>Its numbers</h4>
                <dl className={styles.numbers}>{r.numbers.map((n) => <div key={n.label}><dt>{n.label}</dt><dd>{n.value}</dd></div>)}</dl>
              </>
            )}
            {r.technical.length > 0 && (
              <>
                <h4>Technical detail</h4>
                <dl className={styles.tech}>{r.technical.map((t) => <div key={t.label}><dt>{t.label}</dt><dd>{t.text}</dd></div>)}</dl>
              </>
            )}
          </div>
          <div>
            {canReview && <ReviewForm r={r} review={review} status={status} />}
            <h4>Where it comes from</h4>
            {r.videos.length ? <ul className={styles.videos}>{r.videos.map((v) => <li key={v.id}>{v.title} <span className="muted">{v.id}</span></li>)}</ul> : <p>Written for this app, not from a video.</p>}
          </div>
        </div>
      </details>
    </li>
  );
}

function Quad({ values, holdings, hold }: { values: Record<RoleId, number>; holdings: Holding[]; hold: RoleId | null }) {
  return <dl className={styles.quad}>{holdings.map((h) => <div key={h.id} data-on={hold === h.id || undefined}><dt>{h.name}</dt><dd>{values[h.id]}</dd></div>)}</dl>;
}

function ReviewForm({ r, review, status }: { r: RuleView; review: Review | undefined; status: Status }) {
  const [state, action, pending] = useActionState(saveReview, undefined);
  const [note, setNote] = useState(review?.note ?? "");
  return (
    <form action={action} className={styles.review}>
      <h4>Your review</h4>
      {review?.reviewedAt && <p>{status === "done" ? `Reviewed on ${day(review.reviewedAt)}.` : `You reviewed it on ${day(review.reviewedAt)}. It has changed since then.`}</p>}
      <input type="hidden" name="id" value={r.id} />
      <input type="hidden" name="version" value={r.version} />
      <label>Note<textarea name="note" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Something to check or change" /></label>
      <div className={styles.buttons}>
        {status !== "done" && <button type="submit" name="intent" value="review" className="primary" disabled={pending}>Mark as reviewed</button>}
        <button type="submit" name="intent" value="note" disabled={pending || note.trim() === (review?.note ?? "")}>Save note</button>
        {status === "done" && <button type="submit" name="intent" value="undo" disabled={pending}>Undo review</button>}
      </div>
      {state?.error && <p className="notice error" role="alert">{state.error}</p>}
      {state?.message && <p className="pos" role="status">{state.message}</p>}
    </form>
  );
}
