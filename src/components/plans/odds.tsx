"use client";

import { useEffect, useState } from "react";
import { claimIn, comparable, inWords, ODDS_TEST, oddsOf, type OddsTable, type Years } from "@/lib/odds";
import type { CompanyFigures } from "@/lib/company-rating";

// Under a member's reason: how often companies like this one kept growing that fast. It opens by itself when
// the reason names a growth in sales. The number is always theirs, we never fill one in for them.

let table: Promise<OddsTable> | null = null;
const load = () => (table ??= import("../../../data/growth-odds.json").then((m) => m.default as unknown as OddsTable).catch((e) => { table = null; throw e; }));

export function GrowthOdds({ why, figures }: { why: string; figures: CompanyFigures | null | undefined }) {
  const own = comparable(figures), claim = claimIn(why);
  const [mine, setMine] = useState<{ target: string; years: Years } | null>(null), [t, setT] = useState<OddsTable | "failed" | null>(null);
  const now = mine ?? claim, open = !!own && !!now;
  useEffect(() => { if (open && !t) load().then(setT, () => setT("failed")); }, [open, t]);
  if (!own) return null;
  if (!now) return <button type="button" className="link pl-oddsopen" onClick={() => setMine({ target: "", years: 3 })}>How often do sales grow that fast?</button>;
  const n = now.target.trim() === "" ? NaN : Number(now.target), odds = t && t !== "failed" && !Number.isNaN(n) ? oddsOf(t, own, n, now.years) : null;
  return (
    <div className="pl-odds">
      <p>Total sales grow <input type="text" inputMode="decimal" maxLength={5} aria-label="Growth a year, in percent" value={now.target} onChange={(e) => setMine({ ...now, target: e.target.value })} />% a year for <select aria-label="For how long" value={now.years} onChange={(e) => setMine({ ...now, years: Number(e.target.value) as Years })}>{[1, 2, 3].map((y) => <option key={y} value={y}>{y} year{y > 1 ? "s" : ""}</option>)}</select></p>
      {t === "failed" ? <small>Could not load this. Reload the page to try again.</small>
        : !odds ? <small>{now.target.trim() === "" ? "Fill in the growth you count on." : t ? "Use a number from 0 to 100." : "Loading…"}</small>
          : <>
            <span className="pl-dots" aria-hidden="true">{Array.from({ length: 100 }, (_, i) => <i key={i} className={i < Math.round(odds.in100) ? "on" : undefined} />)}</span>
            <p role="status"><b>{inWords(odds.in100)}</b> similar companies did.</p>
            <details>
              <summary>Similar how?</summary>
              <p>{odds.companies.toLocaleString("en-US")} companies {odds.like}. Each year from 2012 on counts, {odds.cases.toLocaleString("en-US")} in all. Another {Math.round(odds.gone * 100)} in 100 were bought, failed or stopped reporting first, and are left out. Growth from buying other companies counts.</p>
              <p>{ODDS_TEST} This is what others did. It is not a forecast for this company or its share price.</p>
            </details>
          </>}
    </div>
  );
}
