"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { ANSWERS, type Answer } from "@/lib/plans";
import type { Facts } from "./facts";
import { planMarks, PlanStrip, StockPlan } from "./stock-plan";
import { usePlans } from "./use-plans";

/** The upper part of Charts where members write their own plans: their stocks, the research and the plan. */
export function PlanPage({ x, owned, open, setMarks }: { x: Facts | null; owned: string[]; open: (sym: string) => void; setMarks: (m: { price: number; title: string }[]) => void }): ReactNode {
  const [state, store] = usePlans(), item = x ? state.items[x.sym] : undefined, answered = useRef(false);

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

  return (
    <>
      <PlanStrip owned={owned} state={state} current={x?.sym ?? ""} open={open} />
      <StockPlan x={x} state={state} store={store} />
    </>
  );
}
