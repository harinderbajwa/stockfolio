"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { createPlanStore, type PlanStore, type Snapshot } from "./plan-store";

const EMPTY: Snapshot = { ready: false, broken: "", items: {}, save: "", problem: "", email: null, reviews: true, combine: true };

/** The member's plans, and what changes them. */
export function usePlans(): [Snapshot, PlanStore] {
  const [store] = useState(createPlanStore);
  const state = useSyncExternalStore(store.subscribe, store.get, () => EMPTY);
  useEffect(() => {
    store.start();
    const leave = () => { if (document.visibilityState === "hidden") store.flushAll(); };
    document.addEventListener("visibilitychange", leave);
    return () => { document.removeEventListener("visibilitychange", leave); store.flushAll(); };
  }, [store]);
  return [state, store];
}
