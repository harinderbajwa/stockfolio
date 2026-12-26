import { reportIn, type Known } from "@/lib/known";
import { nyDay } from "@/lib/look-back";
import styles from "./decisions.module.css";

const WORD = { good: "Reassuring", look: "Worth a look", unknown: "Unclear" } as const;

/** What our research showed on the day they decided. */
export function KnownThen({ known, at }: { known: Known; at: string }) {
  const figures = known.points.filter((p) => p.used.length > 0);
  return (
    <div className={styles.known}>
      <ul>
        {known.points.map((p) => <li key={p.label}><span>{p.label}</span><b>{p.tile}</b><span className={styles[p.state]}><i aria-hidden="true" />{WORD[p.state]}</span></li>)}
        {known.company && <li><span>Next report</span><b>{reportIn(known, nyDay(at))}</b></li>}
      </ul>
      {figures.length > 0 && <details><summary>The figures that day</summary><dl>{figures.flatMap((p) => p.used.map(([k, v], i) => <div key={p.label + i}><dt>{k}</dt><dd>{v}</dd></div>))}</dl></details>}
      {known.rebuilt ? <>
        <small>Rebuilt today from what was public before that day.</small>
        {known.company && known.next && <small>The next report’s date may not have been set yet.</small>}
        <small>Not known: news{known.company && ", later forecasts, our letter"}.</small>
      </> : <>
        <small>Saved when you decided and not changed since.</small>
        {known.company && <small>We had no analysts’ forecasts for later reports.</small>}
      </>}
    </div>
  );
}
