"use client";

import { useEffect, useState } from "react";
import type { DecisionsAnswer } from "@/app/api/portfolio/decisions/route";
import type { LookBack } from "@/lib/look-back";

/** Their earlier decisions with what came of them. Null until they are known, and when they cannot be read: patterns are
 *  extra, so nothing is said about that. Read again each time and never kept, so they are up to date and always their own. */
export function usePastDecisions(): LookBack[] | null {
  const [list, setList] = useState<LookBack[] | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    fetch("/api/portfolio/decisions", { signal: stop.signal }).then((r) => (r.ok ? r.json() : null))
      .then((a: DecisionsAnswer | null) => { if (a && !a.missing && !stop.signal.aborted) setList(a.list); }).catch(() => {});
    return () => stop.abort();
  }, []);
  return list;
}
