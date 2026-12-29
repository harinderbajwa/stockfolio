import { useState } from "react";
import { points, way, type Day, type News, type Week } from "@/lib/chart-rules/week";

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
      <Parts day={day} group={week.group} />
      <div className="pl-news">
        <h3>{day.live ? "News so far" : "News by that day’s close"}</h3>
        {day.news.length ? <Items list={day.news.slice(0, 3)} /> : <p>{week.sees && week.sees < day.day ? "Nothing stood out. Many moves have no clear news." : "Our saved headlines don’t go back that far yet."}</p>}
        {day.econ.length > 0 && <p>US reports that day: {day.econ.join(", ")}</p>}
        {day === week.days.at(-1) && week.since.length > 0 && <><h3>Since that close</h3><Items list={week.since.slice(0, 2)} /></>}
        {day.more && <div className="pl-story"><p><b>{day.more.text}</b></p>{day.more.news.length > 0 && <Items list={day.more.news.slice(0, 3)} />}</div>}
      </div>
    </div>
  );
}

function Parts({ day, group }: { day: Day; group: string | null }) {
  const p = day.parts, rows: [string, number][] = p ? [["Whole market", p.market], ...(p.group === null || !group ? [] : [[cap(group), p.group] as [string, number]]), ["Its own", p.own]] : [], most = Math.max(...rows.map(([, v]) => Math.abs(v)), 0.001);
  return (
    <div className="pl-parts">
      <h2>{way(day.move)} {day.live ? "today" : `on ${date(day.day)}`}</h2>
      {p ? <>
        {day.says && <p>{day.says}.</p>}
        <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className={tone(v)}><i aria-hidden="true"><i style={{ width: `${(Math.abs(v) / most) * 50}%`, [v < 0 ? "right" : "left"]: "50%" }} /></i>{signed(v)}</dd></div>)}</dl>
        <small>What it moved with, not proof of why.</small>
      </> : <p>We can’t split this move: we need the market’s price for that day and half a year of past prices.</p>}
    </div>
  );
}

const Items = ({ list }: { list: News[] }) => <ul>{list.map((n) => <li key={n.url}><a href={n.url} target="_blank" rel="noopener noreferrer">{n.title}</a><small>{n.publisher}, {when(n.at)}</small></li>)}</ul>;
