import type { Metadata } from "next";
import Link from "next/link";
import { RecordForm } from "@/app/admin/admin-controls";
import styles from "@/app/scorecard/scorecard.module.css";
import { requireAdmin } from "@/lib/auth";
import { ROLE_OF, RULE_CODES, SPANS } from "@/lib/chart-rules/record.js";
import { ROLES } from "@/lib/chart-rules/ladder.js";
import { ruleById } from "@/lib/chart-rules/library.js";
import { HOLD } from "@/lib/chart-rules/plain.js";
import { RIDES } from "@/lib/chart-rules/risk.js";
import { FULL, getRecord, type RecordReport, type Total } from "@/lib/record";

export const metadata: Metadata = { title: "Daily record" };
export const maxDuration = 300; // "Update the record now" goes through every stock

const AIM = 80;
const TIMES: Record<number, string> = { 1: "Next day", 5: "A week", 15: "3 weeks", 21: "A month", 63: "3 months", 126: "6 months", 252: "A year" };
/**
 * Starting days to wait for before reading anything into a result. Readings of neighboring days share
 * most of their time, so it takes about eight separate stretches, and at least a month of days.
 */
const enough = (span: number) => Math.max(20, 8 * span);
/** Cases in a group before it can lead to a suggestion. */
const CASES = 200;
/** How far off a range or a chance may be before we suggest a change. */
const OFF = 0.05;

const SAYS: Record<string, [string, string][]> = {
  new: [["buy", "The chart looks good"], ["wait", "Wait"], ["avoid", "Avoid for now"]],
  ahead: [["add", "Hold, or add more"], ["hold", "Hold"], ["trim", "Consider taking some profit"], ["lean", "Falling"], ["warn", "Warning"]],
};
const CHANCES = [["aim", "Price to aim for"], ["stop", "Price that proves it wrong"], ["own-aim", "Owner: could rise to"], ["own-stop", "Owner: price to watch"]] as const;

const count = (n: number) => n.toLocaleString("en-US");
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const signed = (v: number) => Math.abs(v) < 0.0005 ? "0.0%" : `${v < 0 ? "−" : "+"}${Math.abs(v * 100).toFixed(1)}%`;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const megabytes = (b: number) => `${Math.round(b / 1e6)} MB`;
const early = (t: Total) => t.days < enough(t.span);

/** What the numbers so far would change, for groups with enough separate time and cases. */
function suggestions(totals: Total[]): string[] {
  const out: string[] = [];
  for (const t of totals) {
    if (early(t) || t.n < CASES) continue;
    if (t.kind === "range" && t.part === "all" && t.c != null && Math.abs(t.c - 1) > OFF && Math.abs(t.a / t.n - AIM / 100) > 0.02)
      out.push(`The range for ${TIMES[t.span].toLowerCase()} would have to be ${pct(Math.abs(t.c - 1))} ${t.c > 1 ? "wider" : "narrower"} to hold 8 in 10. It held ${pct(t.a / t.n)}.`);
    const chance = CHANCES.find(([k]) => k === t.kind);
    if (chance && t.b != null && Math.abs(t.a - t.b) > OFF)
      out.push(`${chance[1]}, ${HOLD[ROLES[t.role].id as keyof typeof HOLD].toLowerCase()}: when we said about ${pct(t.a)}, it happened ${pct(t.b)} of the time.`);
  }
  return out;
}

/** A number with how sure we can be about it: grey and marked while there is too little separate time. */
function Cell({ t, children }: { t?: Total; children: (t: Total) => React.ReactNode }) {
  if (!t) return <td className="muted">–</td>;
  return <td className={early(t) ? "muted" : undefined} title={`${count(t.n)} cases from ${t.days} days${early(t) ? `. Too early: wait for ${enough(t.span)} days` : ""}`}>{children(t)}</td>;
}

function Table({ head, rows }: { head: string[]; rows: { name: string; cells: React.ReactNode }[] }) {
  return (
    <div className={styles.scroll}>
      <table className={styles.table}>
        <thead><tr>{head.map((h) => <th scope="col" key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.name}><th scope="row">{r.name}</th>{r.cells}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** One dot for each day: how many of that day's ranges for the next day held. */
function Days({ days }: { days: RecordReport["daily"] }) {
  if (days.length < 2) return null;
  return (
    <figure className={styles.weeks}>
      <figcaption>Each dot is a day: how many stocks stayed inside their usual range the next day. We aim for {AIM}%.</figcaption>
      <div className={styles.plot} role="img" aria-label={`From ${day(days[0].day)} to ${day(days.at(-1)!.day)}, between ${pct(Math.min(...days.map((d) => d.a / d.n)))} and ${pct(Math.max(...days.map((d) => d.a / d.n)))} stayed inside.`}>
        <span className={styles.aim} style={{ bottom: `${AIM}%` }}><small>{AIM}%</small></span>
        {days.map((d) => (
          <span key={d.day} className={styles.week}><i style={{ bottom: `${(100 * d.a) / d.n}%` }} /><em>{day(d.day)}: {pct(d.a / d.n)} inside, {d.b} above, {d.n - d.a - d.b} below</em></span>
        ))}
      </div>
    </figure>
  );
}

export default async function RecordPage() {
  await requireAdmin();
  const r = await getRecord();
  if (!r) return (
    <main className={`wrap ${styles.page}`}>
      <p><Link href="/admin">‹ Admin</Link></p>
      <h1>Daily record</h1>
      <p className="notice error">This isn&apos;t set up yet. Run <code>supabase/migrations/20261226000000_daily_record.sql</code> in the Supabase SQL Editor. Recording starts the same night. It can&apos;t be filled in for earlier days.</p>
    </main>
  );

  const at = new Map(r.totals.map((t) => [[t.kind, t.role, t.part, t.span].join(), t]));
  const get = (kind: string, role: number, part: string | number, span: number) => at.get([kind, role, part, span].join());
  const spanOf = (role: string) => Number(Object.keys(ROLE_OF).find((s) => ROLE_OF[+s as keyof typeof ROLE_OF] === role));
  const spans = SPANS.filter((s) => r.totals.some((t) => t.span === s)), found = suggestions(r.totals);
  const ruleName = (code: number) => ruleById[RULE_CODES[Math.abs(code) - 1]]?.name ?? RULE_CODES[Math.abs(code) - 1];

  return (
    <main className={`wrap ${styles.page}`}>
      <p><Link href="/admin">‹ Admin</Link></p>
      <h1>Daily record</h1>
      <p className={styles.lede}>
        {r.days ? <>Every reading of {count(r.stocks)} stocks and funds, saved for {count(r.days)} {r.days === 1 ? "day" : "days"} since {day(r.first!)}. {count(r.results)} of them have been compared with what happened.</>
          : <>Nothing is saved yet. The first readings come after the next close.</>}
      </p>
      <p className={styles.note}>
        Only you can see this page. For each stock we save four holding times, each for someone who doesn&apos;t own it, owns it with a gain and owns it with a loss. Rows can&apos;t be changed or added for past days.
        {" "}The record takes {megabytes(r.bytes)} and the whole database {megabytes(r.database)}. Recording stops at {megabytes(FULL)}.
        {r.missing > 0 && ` ${count(r.missing)} readings could not be checked because the stock had no price any more.`}
      </p>
      <RecordForm />

      <section>
        <h2>What we could change</h2>
        {found.length ? <ul className={styles.rules}>{found.map((x) => <li key={x}>{x}</li>)}</ul>
          : <p>Nothing yet. A suggestion needs {CASES} cases and enough separate time: {enough(1)} trading days for the next day, {enough(5)} for a week, {enough(63)} for three months.</p>}
        <p className={styles.note}>Nothing changes by itself. A change should first be tested on past prices it was not taken from, or we would only be fitting it to these months.</p>
      </section>

      {r.daily.length > 0 && (
        <section>
          <h2>Day by day</h2>
          <Days days={r.daily} />
          {r.surprises.length > 0 && <>
            <p className={styles.sub}>Biggest surprises, {day(r.surprises[0].made_on)} to {day(r.surprises[0].end_on)}</p>
            <Table head={["Stock", "Moved", "Against its usual day", "Report expected"]} rows={r.surprises.map((s) => ({
              name: s.symbol,
              cells: <><td>{signed(s.ended - 1)}</td><td>{Math.abs(s.steps).toFixed(1)} times as much</td><td>{s.report == null ? "Not known" : s.report ? "Within a week" : "No"}</td></>,
            }))} />
          </>}
        </section>
      )}

      {spans.length > 0 && <>
        <section>
          <h2>Ranges: how often the price stayed inside</h2>
          <p className={styles.note}>We aim for {AIM}%. Grey means it is too early to say. Point at a number to see how many cases are behind it.</p>
          <Table head={["", ...spans.map((s) => TIMES[s])]} rows={[
            { name: "All stocks", cells: spans.map((s) => <Cell key={s} t={get("range", -1, "all", s)}>{(t) => <b>{pct(t.a / t.n)}</b>}</Cell>) },
            ...RIDES.map((x, i) => ({ name: x.name, cells: spans.map((s) => <Cell key={s} t={get("range", -1, i, s)}>{(t) => pct(t.a / t.n)}</Cell>) })),
            { name: "Ended above", cells: spans.map((s) => <Cell key={s} t={get("range", -1, "all", s)}>{(t) => pct(t.b! / t.n)}</Cell>) },
            { name: "Ended below", cells: spans.map((s) => <Cell key={s} t={get("range", -1, "all", s)}>{(t) => pct((t.n - t.a - t.b!) / t.n)}</Cell>) },
            { name: "Width it needed", cells: spans.map((s) => <Cell key={s} t={get("range", -1, "all", s)}>{(t) => t.c == null ? "–" : `${Math.round(t.c * 100)}% of ours`}</Cell>) },
          ]} />
        </section>

        <section>
          <h2>What we said, and how the stock did next to the others</h2>
          <p className={styles.note}>How much better or worse than the average of all stocks we follow. Around zero means the words told nothing about the price.</p>
          {ROLES.map((role, k) => {
            const own = spans.filter((s) => s <= spanOf(role.id));
            const rows = (["new", "ahead"] as const).flatMap((kind) => SAYS[kind].map(([key, name]) => ({ kind, key, name: `${kind === "new" ? "Not owned" : "Owned"}: ${name}` })))
              .filter((x) => own.some((s) => get(x.kind, k, x.key, s)));
            return rows.length > 0 && <details className={styles.more} key={role.id}>
              <summary>{HOLD[role.id as keyof typeof HOLD]}</summary>
              <Table head={["", ...own.map((s) => TIMES[s])]} rows={rows.map((x) => ({ name: x.name, cells: own.map((s) => <Cell key={s} t={get(x.kind, k, x.key, s)}>{(t) => signed(t.b!)}</Cell>) }))} />
            </details>;
          })}
          <p className={styles.note}>An owner with a loss gets the same words, except that “{SAYS.ahead[2][1]}” becomes “Hold”. Both are saved.</p>
        </section>

        <section>
          <h2>Chances: what we said and how often it happened</h2>
          {CHANCES.map(([kind, name]) => {
            const roles = ROLES.map((x, k) => ({ x, k, s: spanOf(x.id) })).filter(({ k, s }) => Array.from({ length: 10 }, (_, i) => i).some((i) => get(kind, k, i, s)));
            return roles.length > 0 && <details className={styles.more} key={kind}>
              <summary>{name}</summary>
              <Table head={["We said", ...roles.map(({ x }) => HOLD[x.id as keyof typeof HOLD])]} rows={Array.from({ length: 10 }, (_, i) => i).filter((i) => roles.some(({ k, s }) => get(kind, k, i, s)))
                .map((i) => ({ name: `${i * 10} to ${i * 10 + 10}%`, cells: roles.map(({ k, s }) => <Cell key={k} t={get(kind, k, i, s)}>{(t) => <>{pct(t.b!)} <small>of {count(t.n)}</small></>}</Cell>) }))} />
            </details>;
          })}
        </section>

        <section>
          <h2>Each rule by itself</h2>
          <p className={styles.note}>How stocks did next to the others after a rule spoke for or against them, over the holding time. With this many rules some will look good by luck.</p>
          {ROLES.map((role, k) => {
            const s = spanOf(role.id), rows = r.totals.filter((t) => t.kind === "check" && t.role === k && t.span === s).sort((a, b) => b.b! - a.b!);
            return rows.length > 0 && (
              <details className={styles.more} key={role.id}>
                <summary>{HOLD[role.id as keyof typeof HOLD]}, after {TIMES[s].toLowerCase()}</summary>
                <Table head={["Rule", "Next to the others", "Cases", "Days"]} rows={rows.map((t) => ({
                  name: `${ruleName(+t.part)}, ${+t.part > 0 ? "for" : "against"}`,
                  cells: <><Cell t={t}>{() => signed(t.b!)}</Cell><td>{count(t.n)}</td><td>{t.days}</td></>,
                }))} />
              </details>
            );
          })}
        </section>
      </>}
    </main>
  );
}
