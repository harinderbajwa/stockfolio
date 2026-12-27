"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ANSWERS, type Answer } from "@/lib/plans";
import type { Facts } from "./facts";
import { FreshLook, FreshWait, toLookAt } from "./fresh-look";
import { planMarks, PlanStrip, StockPlan } from "./stock-plan";
import { usePlans } from "./use-plans";

const never = () => () => {};

/** The upper part of Charts: their stocks, the research and the plan. */
export function PlanPage({ x, owned, open, setMarks, askAi }: { x: Facts | null; askAi: boolean; owned: string[]; open: (sym: string) => void; setMarks: (m: { price: number; title: string }[]) => void }): ReactNode {
  const [state, store] = usePlans(), item = x ? state.items[x.sym] : undefined, answered = useRef(false);
  // A fresh look stays on from stock to stock until they leave it. A link from Portfolio starts it.
  const asked = useSyncExternalStore(never, () => new URLSearchParams(location.search).has("fresh"), () => false), [mode, setMode] = useState<boolean | null>(null), fresh = mode ?? asked;
  function leave() {
    const url = new URL(location.href);
    url.searchParams.delete("fresh");
    history.replaceState(history.state, "", url.pathname + url.search + url.hash);
    setMode(false);
    scrollTo({ top: 0 });
  }

  useEffect(() => { setMarks(planMarks(item)); }, [item, setMarks]);
  useEffect(() => { if (x && item) void store.openLog(x.sym); }, [x, item, store]);
  // A button in an email carries the answer. It counts once, and only for the stock the email was about.
  useEffect(() => {
    if (!x || !x.answered || !state.ready || answered.current) return;
    answered.current = true;
    const url = new URL(location.href), given = url.searchParams.get("answer");
    if (!given) return;
    url.searchParams.delete("answer");
    history.replaceState(null, "", url.pathname + url.search + url.hash);
    if (item && Object.hasOwn(ANSWERS, given) && decodeURIComponent(url.hash.slice(1)).toUpperCase() === x.sym) void store.answer(x.sym, given as Answer, { price: x.now, owned: !!x.pos?.owns, hold_for: x.L.role });
  }, [x, item, state.ready, store]);

  if (fresh && !state.broken) {
    if (!x || !x.answered || !state.ready) return <FreshWait />;
    if (x.pos?.owns && item?.why.trim()) return <FreshLook key={x.sym} x={x} item={item} state={state} store={store} rest={toLookAt(owned, state.items).filter((s) => s !== x.sym)} open={(s) => { setMode(true); open(s); }} leave={leave} />; // the address loses "fresh" when a stock opens
  }
  return (
    <>
      <PlanStrip owned={owned} state={state} current={x?.sym ?? ""} open={open} />
      <StockPlan askAi={askAi} x={x} state={state} store={store} fresh={() => { setMode(true); scrollTo({ top: 0 }); }} />
    </>
  );
}
