import Link from "next/link";
import { readConflict } from "@/lib/chart-rules/conflict";
import type { Facts } from "./facts";
import { FactArrow } from "./gist";

const move = (v: number) => (Math.abs(v) < 0.0005 ? "level" : `${v < 0 ? "down" : "up"} ${Math.abs(v * 100).toFixed(Math.abs(v) < 0.0995 ? 1 : 0)}%`);

/** Facts about one stock that point different ways, two by two. The rules and the wording are in chart-rules/conflict.js. */
export function Conflict({ x }: { x: Facts }) {
  const c = readConflict(x);
  if (!c) return null;
  return (
    <section className="pl-conflict" aria-label="Where the evidence disagrees" aria-busy={c.state === "loading"}>
      <div className="pl-saw"><h2>{c.title}</h2><p>{c.text}</p></div>
      {c.pairs.length > 0 && (
        <ul className="pl-pairs">
          {c.pairs.map(({ id, a, b }) => (
            <li key={id}>
              <p><FactArrow fact={a} />{a.text}</p>
              <p><FactArrow fact={b} /><span><i>but</i> {b.text[0].toLowerCase() + b.text.slice(1)}</span></p>
            </li>
          ))}
        </ul>
      )}
      {c.state !== "loading" && (
        <div className="pl-around">
          <details>
            <summary>What we compared</summary>
            <div>
              <dl>{[...c.seen, ...(c.moves ?? []).map((m): [string, string] => [`${m.name}, past three months`, move(m.move)])].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
              <div>{c.pairs.map((p) => <p key={p.id}>{p.a.text}, but {p.b.text[0].toLowerCase() + p.b.text.slice(1)}: {p.note[0].toLowerCase() + p.note.slice(1)}</p>)}<p>{c.next}.</p><h3>Does it say what comes next?</h3><p>{c.test} <Link href="/scorecard/evidence">See the results</Link></p></div>
            </div>
          </details>
        </div>
      )}
    </section>
  );
}
