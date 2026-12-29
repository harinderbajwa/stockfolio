import { useState } from "react";
import { points, way, type Day, type News, type Reason, type Week } from "@/lib/chart-rules/week";

// "This week" on Charts: a button for each of the last five trading days, what that day's move went with, what
// came out by then, and the days before it that belong to the same story (chart-rules/week.js).

const at = (d: string) => new Date(d + "T12:00:00");
const weekday = (d: string) => at(d).toLocaleDateString("en-US", { weekday: "short" }), date = (d: string) => at(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const when = (s: number) => new Date(s * 1000).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET";
const tone = (v: number) => (v > 0 ? "up" : v < 0 ? "down" : "");
const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${points(v)}`;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function ThisWeek({ week }: { week: Week }) {
  const [picked, pick] = useState<string | null>(null), day = week.days.find((d) => d.day === picked) ?? week.days.at(-1)!;
  return (
    <div className="pl-week">
      <div className="pl-days" role="group" aria-label="Day">
        {week.days.map((d) => (
          <button key={d.day} type="button" aria-pressed={d === day} onClick={() => pick(d.day)}>
            <span>{d.live ? "Today" : weekday(d.day)}</span><b className={tone(d.move)}><span aria-hidden="true">{d.move < 0 ? "▼" : d.move > 0 ? "▲" : ""}</span><span className="sr-only">{d.move < 0 ? "down " : d.move > 0 ? "up " : ""}</span>{points(d.move)}</b>
          </button>
        ))}
      </div>
      <Parts day={day} />
      <div className="pl-news">
        <h3>{day.live ? "About the company, so far" : "About the company, by that day’s close"}</h3>
        {day.news.length ? <Items list={day.news.slice(0, 3)} /> : <p>{week.sees && week.sees < day.day ? "Nothing stood out. Many moves have no clear news." : "Our saved headlines don’t go back that far yet."}</p>}
        {day.rows.filter((r) => r.reasons.length > 0).map((r) => <div key={r.id}><h3>{r.name}</h3>{sameNews(r.reasons).map((l) => <Why key={l[0].words} reasons={l} live={day.live} />)}</div>)}
        {day.known && <p>{day.known}</p>}
        {day.econ.length > 0 && <p>US reports that day: {day.econ.join(", ")}</p>}
        {day === week.days.at(-1) && week.since.length > 0 && <><h3>Since that close</h3><Items list={week.since.slice(0, 2)} /></>}
        {day.more && <div className="pl-story"><p><b>{day.more.text}</b></p>{day.more.news.length > 0 && <Items list={day.more.news.slice(0, 3)} />}</div>}
      </div>
    </div>
  );
}

function Parts({ day }: { day: Day }) {
  const rows = day.rows, most = Math.max(...rows.map((r) => Math.abs(r.v)), 0.001), mixed = rows.some((r) => r.share === null);
  return (
    <div className="pl-parts">
      <h2>{way(day.move)} {day.live ? "today" : `on ${date(day.day)}`}</h2>
      {day.parts ? <>
        {day.says && <p>{day.says}.</p>}
        <dl>{rows.map(({ id, name, v, share, reasons }) => (
          <div key={id}>
            <dt>{name}{reasons.length > 0 ? <small>{reasons.map((r) => r.words).join(", ")}</small> : id === "own" && day.unknown && <small>No clear reason found</small>}</dt>
            <dd className={tone(v)}><i aria-hidden="true"><i style={{ width: `${(Math.abs(v) / most) * 50}%`, [v < 0 ? "right" : "left"]: "50%" }} /></i><span>{signed(v)}</span>{share !== null && <b>{share}%</b>}</dd>
          </div>
        ))}</dl>
        <small>{mixed ? "The parts pull both ways, so none is a share of the whole. " : ""}What it moved with, not proof of why.</small>
      </> : <p>We can’t split this move: we need the market’s price for that day and half a year of past prices.</p>}
    </div>
  );
}

/** Reasons that one headline gives together, so that it stands there once. */
const sameNews = (list: Reason[]) => [...new Set(list.map((r) => r.news[0].url))].map((u) => list.filter((r) => r.news[0].url === u));
/** One reason in the news, with its newest headline. Two on one day are never given a share each: prices can't tell. */
const Why = ({ reasons: [{ since, today, news }, ...more], reasons, live }: { reasons: Reason[]; live: boolean }) => (
  <div className="pl-cause"><b>{cap(reasons.map((r) => r.words).join(" and "))}</b>{since && !more.length ? ` in the news since ${date(since)}${today ? "" : live ? ", nothing new today" : ", nothing new that day"}` : ""}<a href={news[0].url} target="_blank" rel="noopener noreferrer">{news[0].title}</a><small>{news[0].publisher}, {when(news[0].at)}</small></div>
);
const Items = ({ list }: { list: News[] }) => <ul>{list.map((n) => <li key={n.url}><a href={n.url} target="_blank" rel="noopener noreferrer">{n.title}</a><small>{n.publisher}, {when(n.at)}</small>{n.hour && <span>{n.hour}</span>}</li>)}</ul>;
