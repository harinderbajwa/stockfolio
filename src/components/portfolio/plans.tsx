"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { HoldPicker } from "@/components/hold-picker";
import { toLookAt } from "@/components/plans/fresh-look";
import type { Item } from "@/components/plans/plan-store";
import { usePlans } from "@/components/plans/use-plans";
import { Tabs, useTab } from "@/components/tabs";
import { WeeklyOffer } from "@/components/weekly-email";
import { fresh, STAND, standing, waitsFor, type Stand } from "@/lib/plans";
import type { Line } from "@/lib/portfolio";
import { extendedTime, SESSION_NAMES } from "@/lib/session";
import { arrow, change, chart, count, Failed, FinePrint, pct, side, Sold, Spark, StockMap, Stocks, Uncounted, usd, usePortfolio, type Props, type Signal } from "./portfolio";
import { Ask } from "./ask";
import { Decisions, useDecisions } from "./decisions";
import { Dividends } from "./dividends";
import { Losses } from "./losses";
import { Results } from "./results";
import { Part } from "./basis";
import { Moments } from "./moments";
import { OlderTrades } from "./older";
import { RoughRide } from "./rough-ride";
import { SinceTab, sinceWords, useBriefing } from "./since";
import { TaxTab } from "./tax";
import { SharedReasons } from "./shared";
import { InsideFunds } from "./inside";
import { MovedTogether } from "./together";
import page from "./portfolio.module.css";
import { Empty, OwnStock } from "./own-stock";
import base from "./answer.module.css";
import styles from "./plans.module.css";

// Portfolio: which of their plans need a look on top, and one
// thing at a time below it. It never says what to do with a stock.

const TABS = ["since", "plans", "decided", "map", "all", "paid", "loss", "tax", "rough", "did"] as const;

export function PortfolioPlans(props: Props) {
  const { holdings, failed, problem, estimated } = props;
  const { plan, quotes, past, lines, totals, outside, signal, signals, retry, missed } = usePortfolio(props);
  const [tab, open] = useTab(TABS), [state, store] = usePlans(), back = useDecisions(), news = useBriefing(!failed, holdings.length > 0);
  if (failed) return <Failed />;

  // Plans can also be about stocks they do not own yet.
  const owned = new Set(lines.map((l) => l.s)), list: Card[] = [...lines.map((l) => ({ s: l.s, l })), ...Object.keys(state.items).filter((s) => !owned.has(s)).map((s) => ({ s }))]
    .map((x) => ({ ...x, item: state.items[x.s], stand: standing(state.items[x.s], state.items[x.s]?.rows ?? []) }));
  const top = <div className={page.top}><h1>Your portfolio</h1>{holdings.length > 0 && <HoldPicker plan={plan} />}</div>;
  const wrong = problem && <p className="notice">{problem.text} <Link href={`/account#${problem.at}`}>Fix it</Link></p>;
  if (!list.length) return <main className={`wrap ${page.page} ${base.page}`}>{top}{wrong}<Empty /></main>;

  const by = (k: Stand) => list.filter((x) => x.stand === k), looks = toLookAt([...owned], state.items), look = by("look"), quiet = by("quiet"), below = lines.filter((l) => l.gain != null && l.gain <= -1).length, ready = state.ready;
  const panel = (id: (typeof TABS)[number], children: ReactNode) => tab === id && <div role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`} className={base.panel}>{children}</div>;
  return (
    <main className={`wrap sf-new ${page.page} ${base.page}`}>
      {top}{wrong}
      <section className={`${base.band} ${styles.band}`} aria-label="Your plans">
        <div className={`art hills ${base.hills}`} aria-hidden="true" />
        <div>
          <h2>{!ready ? "Loading your plans…" : state.broken ? "Your plans could not be loaded" : look.length ? `${count(look.length)} to look at again` : quiet.length ? "Nothing to do today" : "Write your first plan"}</h2>
          {ready && <p>{state.broken || (look.length ? "Something you asked us to watch has happened. Is your reason still true?"
            : quiet.length ? `Nothing you asked us to watch has happened in ${quiet.length === 1 ? "the stock you have a plan for" : `the ${quiet.length} stocks you have plans for`}.`
              : "Say why you own a stock and what would make you look again. We watch it for you every day.")}</p>}
          {ready && !state.broken && <p className={base.acts}>{(look.length ? look : quiet.length ? [] : list).slice(0, 3).map((x) => <Link key={x.s} href={chart(x.s)} prefetch={false}>{look.length ? "Look at" : "Plan"} {x.s}</Link>)}
            {back.ready > 0 && <a href="#decided">Look back on {back.ready} decision{back.ready === 1 ? "" : "s"}</a>}</p>}
        </div>
        {lines.length > 0 && <div className={base.money}>
          <p className={base.worth}><span>Worth today</span><b>{!quotes ? "…" : totals.worth ? usd(totals.worth, 0) : "–"}</b></p>
          <Money label="Since you bought" value={totals.gain} part={totals.gainPct} />
          <Money label="Latest trading day" value={totals.day} part={totals.dayPct} />
          {outside && <Money label={`${SESSION_NAMES[outside.session]}${outside.at == null ? "" : `, ${extendedTime(outside.at)}`}`} value={outside.change} part={outside.part} />}
        </div>}
      </section>

      <Ask state={state} store={store} />

      <Tabs label="About your portfolio" open={tab} onOpen={open} tabs={[
        { id: "since", name: "What changed", says: sinceWords(news.got) },
        { id: "plans", name: "Your plans", says: !ready ? "Loading…" : look.length ? `${look.length} to look at` : `${quiet.length} of ${list.length} written` },
        { id: "decided", name: "Your decisions", says: back.got === null ? "Loading…" : back.ready ? `${back.ready} to look back on` : back.count ? `${back.count} saved` : "Right or lucky?" },
        { id: "map", name: "Map", says: "And what moves together" },
        { id: "all", name: "All stocks", says: count(lines.length) },
        { id: "paid", name: "Dividends", says: "What your stocks pay you" },
        { id: "loss", name: "Losses", says: !quotes ? "Loading…" : below ? `${below} below what you paid` : "Below what you paid" },
        { id: "tax", name: "Taxes", says: "If you sold today" },
        { id: "rough", name: "How rough could it get?", says: "If the market falls" },
        { id: "did", name: "How did I do?", says: "Against the S&P 500" },
      ]} />
      {missed > 0 && <p className="notice" role="status">{count(missed)} could not be checked. <button type="button" onClick={retry}>Try again</button></p>}

      {panel("since", <SinceTab {...news} />)}
      {panel("plans", <>
        {looks.length > 0 && <p className={styles.fresh}><Link href={`/charts?fresh=1#${encodeURIComponent(looks[0])}`} prefetch={false}>Take a fresh look</Link> <span>{looks.length === 1 ? "Your reason" : `Your ${looks.length} reasons`} beside today’s research.</span></p>}
        {ready && !state.broken && (["look", "quiet", "none"] as const).map((k) => <Group key={k} k={k} list={by(k)} signal={signal} />)}
        {ready && !state.broken && <SharedReasons items={state.items} lines={lines} worth={totals.worth} />}
        <WeeklyOffer />
      </>)}
      {panel("decided", <><Part kind="recorded"><Decisions got={back.got} again={back.again} said={back.said} told={back.told} store={store} /></Part><OlderTrades /><Moments /></>)}
      {panel("map", <><InsideFunds lines={lines} quotes={quotes} /><MovedTogether lines={lines} />{quotes && totals.worth > 0 ? <StockMap lines={lines} signal={signal} onRest={() => open("all")} /> : <p className="muted">{quotes ? "Add how many shares you own to see the map." : "Loading prices…"}</p>}<Uncounted quotes={quotes} totals={totals} estimated={estimated} /></>)}
      {panel("all", <><OwnStock holdings={holdings} />{lines.length > 0 && <Stocks lines={lines} signals={signals} quotes={quotes} since={past.since} />}</>)}
      {panel("paid", <Dividends lines={lines} />)}
      {panel("loss", <Losses lines={lines} quotes={quotes} />)}
      {panel("tax", <TaxTab quotes={quotes} />)}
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

type Card = { s: string; l?: Line; item?: Item; stand: Stand };
const TITLES: Record<Stand, string> = { look: STAND.look, quiet: "Quiet", none: "No plan yet" };

function Group({ k, list, signal }: { k: Stand; list: Card[]; signal: Signal }) {
  if (!list.length) return null;
  return (
    <section className={styles.group} aria-label={TITLES[k]}>
      <h2 className={styles[k]}><i aria-hidden="true" />{TITLES[k]} <small>{list.length}</small></h2>
      <ul>
        {list.map(({ s, l, item }) => {
          const x = signal(s), why = item?.why.trim(), rows = item?.rows ?? [];
          return (
            <li key={s}>
              <Link href={chart(s)} prefetch={false}>
                <span className={styles.head}><b>{s}</b><span>{x && <Spark data={x.spark} up={x.spark[x.spark.length - 1] >= x.spark[0]} />}</span>
                  <span className={base.fig}>{l?.worth != null ? usd(l.worth) : l ? "" : "Not owned"}{l?.gainPct != null && <small className={side(l.gainPct)}>{arrow(l.gainPct)} {pct(l.gainPct)}</small>}</span></span>
                {k === "look" && <span className={styles.hit}>{fresh(item, rows).map((r) => r.hit_text).join(" ")}</span>}
                {why && <span className={styles.why}>“{why}”</span>}
                {k === "quiet" && <small>We watch for: {waitsFor(rows, item?.together)}</small>}
                {k === "none" && <small>{item ? "Nothing to watch yet" : "Write a plan"} ›</small>}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
