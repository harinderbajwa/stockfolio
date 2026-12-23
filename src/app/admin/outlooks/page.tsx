import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { CHECK, DOUBTS, doubtName, figureText, filingUrl, getOutlookData, MISTAKES, type Filing, type MistakeId } from "@/lib/outlook-filings";
import admin from "../admin.module.css";
import styles from "./outlooks.module.css";

export const metadata: Metadata = { title: "Outlook filings" };

const PER_PAGE = 40;
const SHOW = { all: "All", wrong: "Measured wrong", unsure: "Parser unsure" } as const;
type Show = keyof typeof SHOW;
type Query = { show?: string; kind?: string; stock?: string; page?: string };

const isMistake = (id: string): id is MistakeId => Object.hasOwn(MISTAKES, id);
const count = (n: number) => n.toLocaleString("en-US");
const share = ([a, b]: readonly [number, number]) => `${((100 * a) / b).toFixed(1)}%`;
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function FilingItem({ f }: { f: Filing }) {
  return (
    <li>
      <div className={styles.head}>
        <b>{f.s}</b>
        <span>{day(f.d)}</span>
        {f.state === "wrong" ? (
          <span className="neg">
            Measured wrong: {f.read ? `${f.right} of ${f.read} figures read were right` : "no figure read"}
            {f.there ? `, ${f.right} of ${f.there} in the filing found` : ", and the filing has no outlook figure"}
          </span>
        ) : (
          <span className={styles.unsure}>Parser unsure, not checked by hand</span>
        )}
        <a href={filingUrl(f)} target="_blank" rel="noreferrer">Open filing<span className="sr-only"> of {f.s}, {day(f.d)} (new tab)</span></a>
      </div>
      {f.state === "wrong" && (
        <ul className={styles.points}>
          {f.bad.map(([kind, read, answer, source], i) => (
            <li key={i}>
              <b>{MISTAKES[kind].name}</b>
              {read && <><br />Parser read: {figureText(read)}</>}
              {answer && <><br />Right answer: {figureText(answer)}</>}
              {source && <q>{source}</q>}
            </li>
          ))}
        </ul>
      )}
      {f.why.length > 0 && (
        <ul className={styles.points}>
          {f.why.map(([kind, text]) => (
            <li key={kind}>
              {f.state === "wrong" && <span className="muted">Parser&apos;s own doubt: </span>}
              {f.state === "wrong" ? doubtName(kind) : <b>{doubtName(kind)}</b>}
              {text && <q>{text}</q>}
            </li>
          ))}
        </ul>
      )}
      {f.state === "wrong" && !f.why.length && <p className="muted">The parser had no doubt here, so this mistake would go through unnoticed.</p>}
      {f.state === "unsure" && (
        <p className="muted">{f.got.length ? `It read: ${f.got.map(figureText).join("; ")}.` : "It read no figure."}</p>
      )}
    </li>
  );
}

export default async function OutlooksPage({ searchParams }: { searchParams: Promise<Query> }) {
  await requireAdmin();
  const [query, data] = await Promise.all([searchParams, getOutlookData()]);
  const { counts, filings } = data;
  const show: Show = query.show === "wrong" || query.show === "unsure" ? query.show : "all";
  const kind = typeof query.kind === "string" && (isMistake(query.kind) || Object.hasOwn(DOUBTS, query.kind)) ? query.kind : "";
  const stock = typeof query.stock === "string" ? query.stock.trim().toUpperCase().slice(0, 10) : "";

  const has = (f: Filing, id: string) => (isMistake(id) ? f.state === "wrong" && f.bad.some((b) => b[0] === id) : f.why.some((w) => w[0] === id));
  const rest = filings.filter((f) => (!kind || has(f, kind)) && (!stock || f.s === stock));
  const found = rest.filter((f) => show === "all" || f.state === show);
  const pages = Math.max(1, Math.ceil(found.length / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(query.page)) || 1));

  const href = (change: Query) => {
    const next = Object.entries({ show, kind, stock, ...change }).filter(([, v]) => v && v !== "all" && v !== "1");
    return `/admin/outlooks${next.length ? `?${new URLSearchParams(next as [string, string][])}` : ""}#filings`;
  };
  const mistakes = (Object.keys(MISTAKES) as MistakeId[]).map((id) => ({ id, n: filings.filter((f) => has(f, id)).length })).filter((m) => m.n).sort((a, b) => b.n - a.n);
  const doubts = Object.keys(DOUBTS).map((id) => ({ id, n: filings.filter((f) => has(f, id)).length, real: data.kinds[id] })).filter((m) => m.n).sort((a, b) => b.n - a.n);

  return (
    <main className="wrap">
      <p style={{ margin: "24px 0 0" }}><Link href="/admin">Back to Admin</Link></p>
      <h1 className={admin.title} style={{ marginTop: 8 }}>Outlook filings</h1>
      <p className={`muted ${styles.text}`}>
        A parser with written rules reads each company&apos;s own sales and earnings outlook from its earnings announcements. This page lists the filings it struggles with, so you can see which rules are missing. Only you can see it, and nothing here changes a signal.
      </p>

      <section aria-labelledby="accuracy" data-part="Accuracy">
        <h2 id="accuracy" className={admin.section}>How accurate it is</h2>
        <div className={admin.stats}>
          <div><b>{share(CHECK.right)}</b><span>of figures right where it was sure ({CHECK.right[0]} of {CHECK.right[1]}). The mark is {CHECK.mark}%.</span></div>
          <div><b>{share(CHECK.found)}</b><span>of the figures in those filings found ({CHECK.found[0]} of {CHECK.found[1]}). The mark is {CHECK.foundMark}%.</span></div>
          <div><b>{CHECK.sure} of {CHECK.filings}</b><span>filings where it was sure</span></div>
        </div>
        <p className={`muted ${styles.text}`}>
          From {CHECK.filings} random filings that no rule was written from, checked on Dec 22, 2026. “Read by hand” on this page means that Claude read the filing and wrote down the right answers without the parser. The engine should use only filings the parser is sure about.
        </p>
      </section>

      <section aria-labelledby="fix" data-part="What to fix">
        <h2 id="fix" className={admin.section}>What to fix</h2>
        <p className={styles.text}>
          The parser went through {count(counts.read)} filings from {data.stocks} stocks: the latest six of each stock and a random set going back to {data.from.slice(0, 4)}. That is a part of all filings, not all of them.
        </p>
        <ul className={styles.text}>
          <li><b>Measured wrong: {count(counts.wrong)}.</b> Out of {count(counts.hand)} filings read by hand, these had at least one figure wrong or missed, which puts the filing below {CHECK.mark}%.</li>
          <li><b>Parser unsure: {count(counts.unsure)}.</b> Nobody has read these by hand, so there is no accuracy for them. In hand-read filings, the parser&apos;s doubt was a real mistake in {counts.handWhyBad} of {counts.handWhy}. Most of those filings were also used to write the rules, so expect more mistakes in new ones.</li>
        </ul>

        <h3 className={styles.sub}>Mistakes found by reading by hand</h3>
        <div className={admin.tableWrap}>
          <table className={`${admin.table} ${styles.kinds}`}>
            <thead><tr><th scope="col">Mistake</th><th scope="col">Filings</th></tr></thead>
            <tbody>
              {mistakes.map((m) => (
                <tr key={m.id} data-on={kind === m.id || undefined}>
                  <td><Link href={href({ kind: m.id, show: "all", stock: "", page: "" })}>{MISTAKES[m.id].name}</Link><br /><span className="muted">{MISTAKES[m.id].means}</span></td>
                  <td>{count(m.n)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h3 className={styles.sub}>Why the parser is unsure</h3>
        <p className={`muted ${styles.text}`}>The last column shows how often a filing with this doubt had a real mistake, where it was read by hand. A high share means a new rule would help most there. A low share means the parser worries too much.</p>
        <div className={admin.tableWrap}>
          <table className={`${admin.table} ${styles.kinds}`}>
            <thead><tr><th scope="col">Reason</th><th scope="col">Filings</th><th scope="col">Real mistakes</th></tr></thead>
            <tbody>
              {doubts.map((m) => (
                <tr key={m.id} data-on={kind === m.id || undefined}>
                  <td><Link href={href({ kind: m.id, show: "all", stock: "", page: "" })}>{DOUBTS[m.id].name}</Link><br /><span className="muted">{DOUBTS[m.id].means}</span></td>
                  <td>{count(m.n)}</td>
                  <td>{m.real ? `${m.real[1]} of ${m.real[0]}` : "None read"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="filings" className={styles.list} aria-labelledby="list" data-part="Filings">
        <h2 id="list" className={admin.section}>Filings</h2>
        <div className={styles.filters}>
          <nav aria-label="Which filings">
            {(Object.keys(SHOW) as Show[]).map((id) => (
              <Link key={id} href={href({ show: id, page: "" })} aria-current={show === id || undefined}>
                {SHOW[id]} ({count(id === "all" ? rest.length : rest.filter((f) => f.state === id).length)})
              </Link>
            ))}
          </nav>
          <form action="/admin/outlooks#filings">
            {show !== "all" && <input type="hidden" name="show" value={show} />}
            {kind && <input type="hidden" name="kind" value={kind} />}
            <label htmlFor="stock">Stock</label>
            <input id="stock" name="stock" defaultValue={stock} placeholder="AAPL" autoComplete="off" autoCapitalize="characters" key={stock} />
            <button type="submit">Show</button>
          </form>
        </div>
        {(kind || stock) && (
          <p>
            {[kind && (isMistake(kind) ? MISTAKES[kind].name : doubtName(kind)), stock && `Stock ${stock}`].filter(Boolean).join(", ")}.{" "}
            <Link href={href({ kind: "", stock: "", page: "" })}>Clear</Link>
          </p>
        )}
        {found.length === 0 ? (
          <p className="muted">No filing on this list matches. A filing is only here if the parser read it badly or was unsure.</p>
        ) : (
          <>
            <ul className={styles.items}>{found.slice((page - 1) * PER_PAGE, page * PER_PAGE).map((f) => <FilingItem key={f.acc} f={f} />)}</ul>
            {pages > 1 && (
              <nav className={styles.pages} aria-label="Pages">
                {page > 1 ? <Link href={href({ page: String(page - 1) })}>Newer</Link> : <span />}
                <span className="muted">Page {page} of {pages}</span>
                {page < pages ? <Link href={href({ page: String(page + 1) })}>Older</Link> : <span />}
              </nav>
            )}
          </>
        )}
      </section>
    </main>
  );
}
