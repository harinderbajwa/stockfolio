import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { KINDS, sideByWords } from "@/lib/chart-rules/sides.js";
import { topicOf } from "@/lib/chart-rules/stories.js";
import { feltOn } from "@/lib/chart-rules/timing.js";
import { getFeatures } from "@/lib/features";
import { hasNewsAi, type Row } from "@/lib/news-ai/judge";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchCloses, type Closes } from "@/lib/yahoo";
import { inTurn } from "@/lib/in-turn";
import styles from "../admin.module.css";

export const metadata: Metadata = { title: "News" };
export const maxDuration = 120;

// How the AI that judges headlines does, next to the words of the same headlines, before its switch is turned on. The
// price is no proof of what a piece of news means, but over many of them a good reader agrees with it more often.

type Side = "good" | "bad" | "unclear";
type Seen = { symbol: string; label: string; kind: string; title: string; url: string; at: number; ai: Side; words: Side; /** beyond the S&P 500 on the day it was felt */ move: number | null };
const BIG = 0.02, WORD = { good: "Good", bad: "Bad", unclear: "No clear side" } as const;
const signed = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v * 100).toFixed(1)}%`;

async function load(): Promise<Seen[] | null> {
  const db = createAdminClient(), rows: Row[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await db.from("news_judged").select("symbol,since,until,events").order("symbol").range(from, from + 499);
    if (error) return null;
    rows.push(...(data as Row[]));
    if (data.length < 500) break;
  }
  const some = rows.filter((r) => r.events.length), prices = new Map<string, Closes>();
  await inTurn(["SPY", ...some.map((r) => r.symbol)], 20, async (part) => { for (const [s, c] of await fetchCloses(part)) prices.set(s, c); }).catch(() => {});
  const spy = prices.get("SPY"), over = (c: Closes | undefined, day: string | null) => { const i = c && day ? c.days.indexOf(day) : -1, a = i > 0 ? c!.closes.get(c!.days[i - 1]) : null, b = i > 0 ? c!.closes.get(day!) : null; return a && b ? b / a - 1 : null; };
  return some.flatMap((r) => r.events.map((e) => {
    const first = e.news[0], c = prices.get(r.symbol), day = c ? feltOn(c.days, first.at) : null, own = over(c, day), all = over(spy, day);
    return { symbol: r.symbol, label: e.label, kind: e.kind, title: first.title, url: first.url, at: first.at, ai: e.side, words: sideByWords(first.title, topicOf(first.title)?.id) as Side, move: own != null && all != null ? own - all : null };
  })).sort((a, b) => b.at - a.at);
}

/** Of those with a side, how often the price went that way. */
const score = (list: Seen[], by: "ai" | "words", least = 0) => {
  const x = list.filter((s) => s[by] !== "unclear" && s.move != null && Math.abs(s.move) >= least && s.move !== 0), hit = x.filter((s) => (s.move! > 0) === (s[by] === "good")).length;
  return x.length ? `${Math.round((hit / x.length) * 100)}% of ${x.length}` : "None yet";
};

export default async function NewsPage() {
  await requireAdmin();
  const [list, features] = await Promise.all([load(), getFeatures()]);
  const sided = (by: "ai" | "words") => (list?.length ? `${Math.round((list.filter((s) => s[by] !== "unclear").length / list.length) * 100)}%` : "None yet");
  return (
    <main className="wrap">
      <p><Link href="/admin">Admin</Link></p>
      <h1 className={styles.title}>News</h1>
      <p className="muted">{!list ? "Not set up yet. Run supabase/migrations/20270104000000_news_ai.sql in Supabase." : !hasNewsAi() ? "The AI has no key yet. Add ANTHROPIC_API_KEY in Vercel, with a spending limit at Anthropic. Until then the words of the headlines decide." : features.news_ai ? "The AI is on: members see what it says." : "The AI works in the background. Members still see what the words of the headlines say, until you turn on “News judged by AI” in Admin."}</p>
      {list && list.length > 0 && <>
        <div className={styles.tableWrap}><table className={styles.table}>
          <thead><tr><th>Events of the last two weeks: {list.length}</th><th>AI</th><th>Words</th></tr></thead>
          <tbody>
            <tr><td>Has a side</td><td>{sided("ai")}</td><td>{sided("words")}</td></tr>
            <tr><td>Price went that way, against the S&amp;P 500</td><td>{score(list, "ai")}</td><td>{score(list, "words")}</td></tr>
            <tr><td>The same, on moves of 2% or more</td><td>{score(list, "ai", BIG)}</td><td>{score(list, "words", BIG)}</td></tr>
          </tbody>
        </table></div>
        <p className="muted">By chance it would be about 50%. Wait for a few hundred on moves of 2% or more. A price can also move for another reason.</p>
        <h2 className={styles.section}>Newest</h2>
        <div className={styles.tableWrap}><table className={styles.table}>
          <thead><tr><th>Stock</th><th>Headline</th><th>Label and kind</th><th>AI</th><th>Words</th><th>Against S&amp;P 500</th></tr></thead>
          <tbody>{list.slice(0, 100).map((s) => (
            <tr key={`${s.symbol}${s.url}`}><td>{s.symbol}</td><td><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a></td><td>{s.label}<br /><span className="muted">{(KINDS as unknown as Record<string, [string, number]>)[s.kind]?.[0]}</span></td><td>{WORD[s.ai]}</td><td>{WORD[s.words]}</td><td>{s.move == null ? "–" : signed(s.move)}</td></tr>
          ))}</tbody>
        </table></div>
      </>}
    </main>
  );
}
