"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useTip, type Tip } from "@/components/explain";
import { HoldPicker } from "@/components/hold-picker";
import { Tabs, useTab } from "@/components/tabs";
import { WeeklyOffer } from "@/components/weekly-email";
import { isFalling } from "@/lib/chart-rules/decide";
import { explainSignal } from "@/lib/chart-rules/plain";
import type { Line, StockSignal, Tone } from "@/lib/portfolio";
import { extendedTime, SESSION_NAMES } from "@/lib/session";
import { arrow, change, chart, count, Empty, Failed, FinePrint, help, icon, ONE_COMPANY, partOf, pct, side, Sold, Spark, StockMap, Stocks, Uncounted, usd, usePortfolio, type Props, type Signal } from "./portfolio";
import { Results } from "./results";
import { RoughRide } from "./rough-ride";
import page from "./portfolio.module.css";
import styles from "./answer.module.css";

// The portfolio with the answer on top: what needs doing, in color, and one thing at a time
// below it. The first tab puts every stock under what to do with it.

const TABS = ["todo", "map", "all", "rough", "did"] as const;

export function PortfolioAnswer(props: Props) {
  const { holdings, failed, problem, estimated } = props;
  const { plan, quotes, past, lines, totals, outside, signal, signals, retry, missed } = usePortfolio(props);
  const [tab, open] = useTab(TABS);
  if (failed) return <Failed />;

  const top = <div className={page.top}><h1>Your portfolio</h1>{holdings.length > 0 && <HoldPicker plan={plan} />}</div>;
  const wrong = problem && <p className="notice">{problem.text} <Link href={`/account#${problem.at}`}>Fix it</Link></p>;
  if (!holdings.length) return <main className={`wrap ${page.page} ${styles.page}`}>{top}{wrong}<Empty /></main>;

  const ready = lines.every((l) => signals[l.s]);
  const looks = needsLook(lines, signal), urgent = new Set(looks.map((x) => x.l.s)).size, known = Object.values(signals).filter((s) => s !== "failed").length;
  const panel = (id: (typeof TABS)[number], children: ReactNode) => tab === id && <div role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`} className={styles.panel}>{children}</div>;
  return (
    <main className={`wrap sf-new ${page.page} ${styles.page}`}>
      {top}{wrong}
      <section className={`${styles.band} ${ready ? styles[!urgent ? (known ? "up" : "off") : looks.some((x) => x.tone === "down") ? "down" : "wait"] : styles.off}`} aria-label="What to do">
        <div className={`art hills ${styles.hills}`} aria-hidden="true" />
        <div>
          <h2>{!ready ? "Checking your stocks…" : urgent ? `${count(urgent)} ${urgent === 1 ? "needs" : "need"} a look` : known ? "Nothing needs a look today" : "No signals right now"}</h2>
          {ready && <Sentence looks={looks} lines={lines} signal={signal} />}
          {ready && looks.length > 0 && <p className={styles.acts}>{firsts(looks).map((x) => <Link key={x.l.s} href={x.help ? help(x.l.s) : chart(x.l.s)} prefetch={false}>Look at {x.l.s}</Link>)}</p>}
        </div>
        <div className={styles.money}>
          <p className={styles.worth}><span>Worth today</span><b>{!quotes ? "…" : totals.worth ? usd(totals.worth, 0) : "–"}</b></p>
          <Money label="Since you bought" value={totals.gain} part={totals.gainPct} />
          <Money label="Latest trading day" value={totals.day} part={totals.dayPct} />
          {outside && <Money label={`${SESSION_NAMES[outside.session]}, ${extendedTime(outside.at)}`} value={outside.change} part={outside.part} />}
        </div>
      </section>

      <Tabs label="About your portfolio" open={tab} onOpen={open} tabs={[
        { id: "todo", name: "What to do", says: ready ? (urgent ? `${count(urgent)} first` : "Hold what you have") : "Checking…" },
        { id: "map", name: "Map", says: "Where your money is" },
        { id: "all", name: "All stocks", says: count(lines.length) },
        { id: "rough", name: "How rough could it get?", says: "If the market falls" },
        { id: "did", name: "How did I do?", says: "Against the S&P 500" },
      ]} />
      {missed > 0 && <p className="notice" role="status">{count(missed)} could not be checked. <button type="button" onClick={retry}>Try again</button></p>}

      {panel("todo", <><Board lines={lines} signal={signal} waiting={lines.filter((l) => !signals[l.s])} missed={lines.filter((l) => signals[l.s] === "failed")} looks={looks} /><WeeklyOffer /></>)}
      {panel("map", <>{quotes && totals.worth > 0 ? <StockMap lines={lines} signal={signal} tall onRest={() => open("all")} /> : <p className="muted">{quotes ? "Add how many shares you own to see the map." : "Loading prices…"}</p>}<Uncounted quotes={quotes} totals={totals} estimated={estimated} /></>)}
      {panel("all", <Stocks lines={lines} signals={signals} quotes={quotes} since={past.since} />)}
      {panel("rough", <RoughRide lines={lines} worth={totals.worth} empty={<p className="muted">Working it out. This needs a share count for your stocks and a year of prices.</p>} />)}
      {panel("did", <><Results inside />{past.sold.length > 0 && <Sold sold={past.sold} />}</>)}
      <FinePrint outside={!!outside} />
    </main>
  );
}

function Money({ label, value, part }: { label: string; value: number | null; part: number | null }) {
  if (value == null || part == null) return null;
  return <p><span>{label}</span><b><i aria-hidden="true">{arrow(value)}</i> {change(value)}</b> <small>{pct(part)}</small></p>;
}

type Item = { l: Line; tone: Tone; says: string; help?: boolean };

/** The few stocks worth opening first: a warning, a chance to take some profit, or too much money in one company. */
function needsLook(lines: Line[], signal: Signal): Item[] {
  const rank = { down: 0, wait: 1, up: 2, off: 2 };
  return lines.flatMap((l) => {
    const s = signal(l.s), out: Item[] = [];
    if (s?.key === "warn") out.push({ l, tone: "down", says: `${l.s}: ${s.title.replace(/^Warning: /, "")}.`, help: true });
    if (s?.key === "trim") out.push({ l, tone: "wait", says: `${l.s} is near a price where it has turned back before: consider taking some profit.` });
    if (l.heavy) out.push({ l, tone: "wait", says: `${l.s} is ${partOf(l.part!)} of your money, in one company.` });
    return out;
  }).sort((a, b) => rank[a.tone] - rank[b.tone] || (b.l.worth ?? 0) - (a.l.worth ?? 0));
}
const firsts = (looks: Item[]) => looks.filter((x, i) => looks.findIndex((y) => y.l.s === x.l.s) === i).slice(0, 3);

function Sentence({ looks, lines, signal }: { looks: Item[]; lines: Line[]; signal: Signal }) {
  const n = (key: string) => lines.filter((l) => signal(l.s)?.key === key).length;
  const falling = n("lean"), add = n("add"), hold = n("hold");
  return (
    <p>{[
      ...looks.slice(0, 2).map((x) => x.says),
      looks.length > 2 && `And ${looks.length - 2} more below.`,
      falling > 0 && `${falling} ${falling === 1 ? "is" : "are"} falling: do not buy more, no rush to sell.`,
      add > 0 && `${add} ${add === 1 ? "is" : "are"} rising again: hold, or add more if you planned to.`,
      hold > 0 && `Hold ${looks.length || falling || add ? "the other " : ""}${hold}.`,
    ].filter(Boolean).join(" ")}</p>
  );
}

type Group = { id: string; tone: Tone; icon: string; title: string; under: string; tip: Tip | null; list: { l: Line; note?: string }[] };
const ORDER = ["warn", "trim", "lean", "add", "hold", "none"];

/** Every stock under what to do with it. */
function Board({ lines, signal, waiting, missed, looks }: { lines: Line[]; signal: Signal; waiting: Line[]; missed: Line[]; looks: Item[] }) {
  const groups = new Map<string, Group>();
  const big = lines.toSorted((a, b) => (b.worth ?? 0) - (a.worth ?? 0));
  for (const key of ORDER) for (const l of big) {
    const s = signal(l.s);
    if (s?.key !== key) continue;
    // An owner can be told to hold for two reasons: it rises, or it goes nowhere. The title tells them apart.
    const id = key === "warn" ? key : s.title;
    if (!groups.has(id)) groups.set(id, group(id, s));
    groups.get(id)!.list.push({ l, note: key === "warn" ? s.title.replace(/^Warning: /, "") : undefined });
  }
  const heavy = looks.filter((x) => x.l.heavy).map((x) => x.l).filter((l, i, a) => a.indexOf(l) === i);
  const all = [...groups.values()];
  if (heavy.length) all.splice(groups.has("warn") ? 1 : 0, 0, { id: "heavy", tone: "wait", icon: "!", title: ONE_COMPANY.short!, under: ONE_COMPANY.means, tip: ONE_COMPANY, list: heavy.map((l) => ({ l, note: `${partOf(l.part!)} of your money in one company` })) });
  if (waiting.length) all.push({ id: "waiting", tone: "off", icon: "…", title: "Checking…", under: "", tip: null, list: waiting.map((l) => ({ l })) });
  if (missed.length) all.push({ id: "missed", tone: "off", icon: "?", title: "Not checked", under: "", tip: null, list: missed.map((l) => ({ l })) });
  return <div className={styles.board}>{all.map((g) => <Column key={g.id} g={g} signal={signal} />)}</div>;
}
function group(id: string, s: StockSignal): Group {
  const x = explainSignal(s.title);
  return { id, tone: s.tone, icon: icon(s), title: x?.short || s.title, under: id === "warn" ? "A warning means take a look. It is not a reason to sell by itself." : x?.short ? `${s.title}.` : x?.todo ?? "", tip: x, list: [] };
}

const FEW = 6;
function Column({ g, signal }: { g: Group; signal: Signal }) {
  const [all, setAll] = useState(false);
  const { area, ask } = useTip(g.title, g.tip);
  return (
    <section className={page[g.tone]} aria-label={g.title}>
      <div className={styles.head} {...area}><h2><i aria-hidden="true">{g.icon}</i>{g.title}</h2>{ask}</div>
      {g.under && <p className={styles.under}>{g.under}</p>}
      <ul>
        {g.list.slice(0, all ? undefined : FEW).map(({ l, note }) => {
          const s = signal(l.s);
          return (
            <li key={l.s}>
              <Link href={isFalling(s ?? null) ? help(l.s) : chart(l.s)} prefetch={false}>
                <b>{l.s}</b>
                <span>{s && <Spark data={s.spark} up={s.spark[s.spark.length - 1] >= s.spark[0]} />}</span>
                <span className={styles.fig}>{l.worth != null ? usd(l.worth) : ""}{l.gainPct != null && <small className={side(l.gainPct)}>{arrow(l.gainPct)} {pct(l.gainPct)}</small>}</span>
                {note && <small className={styles.note}>{note}</small>}
              </Link>
            </li>
          );
        })}
      </ul>
      {g.list.length > FEW && <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${g.list.length}`}</button>}
    </section>
  );
}
