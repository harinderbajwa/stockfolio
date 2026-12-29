import { useState } from "react";
import { points, way, type Day, type Item, type Link, type Week } from "@/lib/chart-rules/week";
import { NewsIcon } from "./news-icons";

// "This week" on Charts: a button for each of the last five trading days, and that day's news as pictures. Bad news on
// the left, good news on the right, larger when it weighs more, each beside the part of the move it is about: the whole
// market, the industry or the company (chart-rules/week.js, sides.js). The headline beside a picture opens the article.

const at = (d: string) => new Date(d + "T12:00:00");
const weekday = (d: string) => at(d).toLocaleDateString("en-US", { weekday: "short" }), date = (d: string) => at(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const when = (s: number) => new Date(s * 1000).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET";
const tone = (v: number) => (v > 0 ? "up" : v < 0 ? "down" : "");
const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${points(v)}`;
const SIDE = { good: "Good news", bad: "Bad news", unclear: "No clear side" } as const;

export function ThisWeek({ week }: { week: Week }) {
  const [picked, pickDay] = useState<string | null>(null), day = week.days.find((d) => d.day === picked) ?? week.days.at(-1)!, last = day === week.days.at(-1);
  const mixed = day.rows.some((r) => r.share === null), row = (k: string) => day.rows.find((r) => r.id === k);
  return (
    <div className="pl-week">
      <div className="pl-days" role="group" aria-label="Day">
        {week.days.map((d) => (
          <button key={d.day} type="button" aria-pressed={d === day} onClick={() => pickDay(d.day)}>
            <span>{d.live ? "Today" : weekday(d.day)}</span><b className={tone(d.move)}><span aria-hidden="true">{d.move < 0 ? "▼" : d.move > 0 ? "▲" : ""}</span><span className="sr-only">{d.move < 0 ? "down " : d.move > 0 ? "up " : ""}</span>{points(d.move)}</b>
          </button>
        ))}
      </div>
      <h2 className="sr-only">{way(day.move)} {day.live ? "today" : `on ${date(day.day)}`}</h2>
      <Seesaw items={[...day.items.market, ...day.items.group, ...day.items.own]} />
      <div className="pl-lanes">
        {day.rows.slice(0, -1).map((r) => <Lane key={r.id} name={r.name} v={r.v} share={r.share} items={r.id === "market" ? day.items.market : day.items.group} around empty={null} />)}
        <Lane name="The company itself" v={row("own")?.v} share={row("own")?.share} items={day.items.own} empty={week.sees && week.sees < day.day ? (day.unknown ? "No clear reason found." : "Nothing stood out.") : "Our saved headlines don’t go back that far yet."} />
        {last && week.since.length > 0 && <Lane name="Since that close" items={week.since} empty={null} />}
      </div>
      <Notes day={day} mixed={mixed} />
    </div>
  );
}

/** How the day's news balances: one ball for each piece, as heavy as it weighs. */
function Seesaw({ items }: { items: Item[] }) {
  const side = (s: Item["side"]) => items.filter((x) => x.side === s).sort((a, b) => b.size - a.size), bad = side("bad"), good = side("good"), sum = (l: Item[]) => l.reduce((t, x) => t + x.size, 0);
  if (!bad.length && !good.length) return null;
  const tilt = Math.max(-9, Math.min(9, (sum(good) - sum(bad)) * 1.5)), R = [0, 6, 8, 10];
  // four beside each other, from the outside in, then on top of those
  const balls = (l: Item[], from: number, step: number) => l.slice(0, 12).map((x, i) => <circle key={x.id} cx={from + step * ((i % 4) * 21 + (Math.floor(i / 4) % 2) * 10)} cy={28 - R[x.size] - Math.floor(i / 4) * 17} r={R[x.size]} />);
  return (
    <div className="pl-seesaw">
      <svg viewBox="0 -34 320 104" aria-hidden="true">
        <g transform={`rotate(${tilt} 160 30)`}><path d="M60 30H260" stroke="var(--ink)" strokeWidth="4" strokeLinecap="round" /><g fill="var(--down)">{balls(bad, 70, 1)}</g><g fill="var(--up)">{balls(good, 250, -1)}</g></g>
        <path d="M160 32l13 34h-26z" fill="var(--ink)" />
      </svg>
      <p><b className="down">{bad.length} bad</b><b className="up">{good.length} good</b></p>
    </div>
  );
}

function Lane({ name, v, share, items, around = false, empty }: { name: string; v?: number; share?: number | null; items: Item[]; around?: boolean; empty: string | null }) {
  const sides = (["bad", "good", "unclear"] as const).map((side) => ({ side, list: items.filter((x) => x.side === side) })).filter((x) => x.list.length), both = sides.filter((x) => x.side !== "unclear").length > 1;
  // the side with more news gets more room
  const wide = (side: Item["side"]) => Math.min(items.filter((x) => x.side === side).length, 3);
  return (
    <section>
      <h3><span>{name}</span>{v !== undefined && <><span className={tone(v)}>{signed(v)}</span>{share != null && <b>{share}%</b>}</>}</h3>
      {sides.length > 0 && <div className={both ? "pl-tones both" : "pl-tones"} style={{ "--sides": `${wide("bad")}fr ${wide("good")}fr` } as React.CSSProperties}>{sides.map(({ side, list }) => (
        <div key={side} className={side}>
          {side === "unclear" && <h4>No clear side</h4>}
          <ul aria-label={SIDE[side]}>{list.map((x) => <Story key={x.id} of={x} around={around} />)}</ul>
        </div>
      ))}</div>}
      {!items.length && empty && <p>{empty}</p>}
    </section>
  );
}

/** One piece of news: its picture, the headline that opens the article, and what else was written about it. */
function Story({ of, around }: { of: Item; around: boolean }) {
  const [first, ...rest] = of.news, more = rest.slice(0, 3), hour = of.news.find((n) => n.hour)?.hour, link = (n: Link) => <><a href={n.url} target="_blank" rel="noopener noreferrer">{n.title}</a><small>{n.publisher}, {when(n.at)}</small></>;
  return (
    <li className={`s${of.size}`}>
      <span className="pl-icon"><NewsIcon kind={of.kind} around={around} /></span>
      <div>
        {link(first)}
        {of.note && <small>{of.note}</small>}{hour && <small>{hour}</small>}
        {more.length > 0 && <details><summary>{more.length} more about this</summary>{more.map((n) => <div key={n.url}>{link(n)}</div>)}</details>}
      </div>
    </li>
  );
}

const Notes = ({ day, mixed }: { day: Day; mixed: boolean }) => (
  <div className="pl-notes">
    {day.more && <p>{day.more.text}</p>}
    {day.known && <p>{day.known}</p>}
    {day.econ.length > 0 && <p>US reports that day: {day.econ.join(", ")}</p>}
    <small>{!day.parts ? "We can’t split this move: we need the market’s price for that day and half a year of past prices." : `${mixed && day.rows.length ? "The parts pull both ways, so none is a share of the whole. " : ""}A larger circle is bigger news, not a bigger effect on the price.`}</small>
  </div>
);
