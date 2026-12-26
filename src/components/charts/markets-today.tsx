"use client";

import { useEffect, useRef, useState } from "react";
import { amount, flat, type Item, type Markets, type News } from "@/lib/market";
import s from "./markets-today.module.css";

// Always on top of /charts, whichever stock is open: how the markets and the parts of the US market
// moved today. Choosing one opens the reason, or says that it is an ordinary move without one.

const OPEN = 60_000, CLOSED = 5 * 60_000;

/** Loads the markets, and again every minute while they are open and the tab is in view. */
function useMarkets() {
  const [data, setData] = useState<Markets | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined, open = false, last = 0, gone = false;
    const load = async () => {
      clearTimeout(timer);
      last = Date.now();
      try {
        const r = await fetch("/api/markets");
        if (!r.ok) throw new Error();
        const got = (await r.json()) as Markets;
        if (gone) return;
        open = got.open; setData(got); setFailed(false);
      } catch { if (!gone) setFailed(true); }
      if (!gone && !document.hidden) timer = setTimeout(load, open ? OPEN : CLOSED);
    };
    const seen = () => {
      clearTimeout(timer);
      if (!document.hidden) timer = setTimeout(load, Math.max(0, last + (open ? OPEN : CLOSED) - Date.now()));
    };
    load();
    document.addEventListener("visibilitychange", seen);
    return () => { gone = true; clearTimeout(timer); document.removeEventListener("visibilitychange", seen); };
  }, []);
  return { data, failed };
}

const tone = (i: Pick<Item, "move" | "id">) => (flat(i.move, i.id) ? "" : i.move > 0 ? s.up : s.down);
const change = (move: number, id: string) => (flat(move, id) ? (id === "rate" ? "0.00 pts" : "0.0%") : `${move > 0 ? "▲" : "▼"} ${amount(move, id).replace(" points", " pts")}`);
const dayName = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const time = (ms: number) => `${new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })} ET`;

const isUnusual = (i: Item) => i.kind === "own" || i.kind === "big";

function Cell({ item, day, open, onOpen }: { item: Item; day: string; open: boolean; onOpen: () => void }) {
  return (
    <li>
      <button type="button" className={s.cell} aria-expanded={open} aria-controls="markets-why" onClick={onOpen}>
        <span>{item.name}{item.day < day && `, ${dayName(item.day).slice(0, 3)}`}</span>
        <b className={tone(item)}>{change(item.move, item.id)}{isUnusual(item) && <i className={s.dot} title="Moved more than usual"><span className="sr-only">, moved more than usual</span></i>}</b>
      </button>
    </li>
  );
}

/** The groups of US companies as one small picture: a bar for each, up or down. It opens the row with their names. */
function Groups({ items, open }: { items: Item[]; open: () => void }) {
  const top = Math.max(...items.map((i) => Math.abs(i.move)), 0.005), up = items.filter((i) => i.move > 0 && !flat(i.move)).length, odd = items.filter(isUnusual);
  return (
    <button type="button" className={s.groups} aria-expanded="false" onClick={open}>
      <span className={s.bars} aria-hidden="true">{items.map((i) => <i key={i.id} className={i.move < 0 ? s.fell : ""} style={{ height: `${Math.max(8, (Math.abs(i.move) / top) * 50)}%` }} />)}</span>
      <span><b>{up === items.length ? `All ${up}` : `${up} of ${items.length}`}</b> groups of US companies rose{odd.length > 0 && `. More than usual: ${odd.map((i) => i.name).join(", ")}`}</span>
      <u>Show</u>
    </button>
  );
}

function Headlines({ news }: { news: News[] }) {
  return (
    <ul className={s.news}>
      {news.map((n) => <li key={n.url}><a href={n.url} target="_blank" rel="noopener noreferrer">{n.title}</a><small>{n.publisher}, {dayName(new Date(n.at * 1000).toLocaleDateString("en-CA", { timeZone: "America/New_York" }))} {time(n.at * 1000)}</small></li>)}
    </ul>
  );
}

function Why({ item, all, onClose }: { item: Item; all: Markets; onClose: () => void }) {
  const wall = all.items.us.some((i) => i.id === item.id), sector = all.items.sectors.some((i) => i.id === item.id);
  // A group that only followed the market has the market's reasons.
  const follows = item.kind === "market" && !item.news.length, news = follows ? all.items.us.find((i) => i.id === "sp500")?.news ?? [] : item.news;
  const up = all.items.sectors.filter((x) => x.move > 0 && !flat(x.move)).length;
  return (
    <div className={s.why} id="markets-why" role="region" aria-label={`Why ${item.name} moved`}>
      <div>
        <p className={s.what}><b>{item.name}</b>{item.aka && ` (${item.aka})`} <b className={tone(item)}>{change(item.move, item.id)}</b>{item.id === "rate" && ` to ${item.level.toFixed(2)}%`}{item.day !== all.day && `, ${dayName(item.day)}`}{isUnusual(item) && <> <i className={s.dot} /> moved more than usual</>}</p>
        <h2>{item.title}</h2>
        <p>{item.text}</p>
      </div>
      <div>
        <h3>{follows ? "News about the whole market" : "In the news"}</h3>
        {news.length ? <Headlines news={news} /> : <p className={s.none}>We found no headline that gives a reason for this move.</p>}
        {news.length > 0 && item.kind === "normal" && <p className={s.none}>Reporters often name a reason on ordinary days too.</p>}
      </div>
      {sector && item.companies.length > 0 && (
        <div>
          <h3>Its largest companies</h3>
          <ul className={s.big}>{item.companies.map((c) => <li key={c.s}><a href={`#${c.s}`}>{c.name}</a> <b className={tone({ move: c.move, id: "" })}>{change(c.move, "")}</b></li>)}</ul>
        </div>
      )}
      {wall && (
        <div>
          <h3>What else we looked at</h3>
          <p>{up} of {all.items.sectors.length} groups of US companies rose.</p>
          <p>{all.reports === null ? "The list of US economic reports could not be loaded." : all.reports.length ? `US economic reports ${all.open ? "today" : "that day"}: ${all.reports.join(", ")}.` : `No US economic report on our calendar ${all.open ? "today" : "for that day"}.`}</p>
        </div>
      )}
      <button type="button" className={s.close} onClick={onClose} aria-label="Close the reason">×</button>
    </div>
  );
}

export function MarketsToday({ wide }: { wide: boolean }) {
  const { data, failed } = useMarkets();
  const [picked, setPicked] = useState<string | null>(null);
  const [groups, setGroups] = useState(false);
  const box = useRef<HTMLElement>(null);
  const every = data ? [...data.items.us, ...data.items.world, ...data.items.sectors] : [];
  const item = every.find((i) => i.id === picked);
  const sp = data?.items.us.find((i) => i.id === "sp500");
  const toggle = (id: string) => setPicked((now) => (now === id ? null : id));
  const close = () => { box.current?.querySelector<HTMLElement>(`[aria-expanded="true"]`)?.focus(); setPicked(null); };
  const cells = (list: Item[]) => list.map((i) => <Cell key={i.id} item={i} day={data!.day} open={i.id === picked} onOpen={() => toggle(i.id)} />);

  return (
    <section ref={box} className={`wrap ${wide ? "sf-new" : ""} ${s.box}`} aria-label="Markets today" data-part="Markets today" onKeyDown={(e) => { if (e.key === "Escape" && item) close(); }}>
      {!data ? (
        <p className={s.wait}>{failed ? "Markets today could not be loaded. It will try again in a few minutes." : "Loading the markets…"}</p>
      ) : (
        <>
          <div className={s.strip}>
            <div className={s.sum}>
              <small>{data.open ? `US market, ${time(data.at)}` : `US market, ${dayName(data.day)}, closed`}</small>
              <strong>{data.title}</strong>
              {sp && <button type="button" aria-expanded={picked === "sp500"} aria-controls="markets-why" onClick={() => toggle("sp500")}>{sp.kind === "big" ? "Bigger than usual" : "Normal movement"}. Why?</button>}
            </div>
            <div className={s.rows}>
              <ul aria-label="Markets">{cells([...data.items.us, ...data.items.world])}</ul>
              {groups ? <ul aria-label="Groups of US companies" id="markets-groups">{cells(data.items.sectors)}</ul> : <Groups items={data.items.sectors} open={() => setGroups(true)} />}
            </div>
          </div>
          {item && <Why item={item} all={data} onClose={close} />}
        </>
      )}
    </section>
  );
}
