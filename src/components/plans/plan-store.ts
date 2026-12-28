import { clean, type Answer, ANSWERS, type Entry, type Plan, type Sure, type Watch, type WatchKind } from "@/lib/plans";
import type { Known } from "@/lib/known";
import { createClient } from "@/lib/supabase/client";

// The member's own plans in the browser: read once, changed at once on the screen and saved by itself a
// moment later. RLS keeps every member to their own rows. Charts and Portfolio both use it.

/** One thing to watch as it is on the screen. `value` can be half typed; `saved` is what the database has. */
export type Row = Watch & { saved: string | null };
export type Item = Plan & { rows: Row[]; log: Entry[] | null };
export type Snapshot = {
  ready: boolean;
  /** why plans cannot be read, or "" */ broken: string;
  items: Record<string, Item>;
  save: "" | "saving" | "saved" | "failed";
  /** what went wrong with the last save */ problem: string;
  /** false when this site does not send emails; null until we know */ email: boolean | null;
  /** the database keeps how sure they were; false until the decision reviews migration has been run */ reviews: boolean;
  /** a plan can wait for everything at once; false until its migration has been run */ combine: boolean;
};
/** What is kept beside each line of the record. */
export type Moment = { price: number | null; owned: boolean | null; hold_for: string | null };
/** What else goes with a decision, or the decision a review is about. */
export type Extra = { sure?: Sure; why?: string; /** what our research showed */ facts?: Known; about?: number };
export type PlanStore = ReturnType<typeof createPlanStore>;

const MISSING = ["42P01", "PGRST205"];
const NO_COLUMN = ["PGRST204", "42703"];
const WAIT = 700;
const blank = (symbol: string): Item => {
  const now = new Date().toISOString();
  return { symbol, why: "", then_do: "", emails: true, answered_at: null, why_at: now, created_at: now, rows: [], log: [] };
};
export const lastReason = (item: Item | undefined) => item?.log?.findLast((e) => e.kind === "reason");

export function createPlanStore() {
  let client: ReturnType<typeof createClient> | undefined; // made on first use, so not while the server renders the page
  const from = (table: string) => (client ??= createClient()).from(table);
  const listeners = new Set<() => void>();
  let state: Snapshot = { ready: false, broken: "", items: {}, save: "", problem: "", email: null, reviews: true, combine: true };
  let started = false, line: Promise<unknown> = Promise.resolve();
  const onServer = new Set<string>(), dirty = new Set<string>(), timers = new Map<string, ReturnType<typeof setTimeout>>(), logs = new Map<string, Promise<void>>();

  const set = (next: Partial<Snapshot>) => { state = { ...state, ...next }; listeners.forEach((fn) => fn()); };
  const change = (sym: string, fn: (i: Item) => Item) => set({ items: { ...state.items, [sym]: fn(state.items[sym] ?? blank(sym)) } });

  async function load() {
    const read = async () => {
      const cols = "symbol, why, then_do, emails, answered_at, why_at, created_at", got = await from("member_plans").select(`${cols}, together`).order("symbol");
      if (got.error?.code !== "42703") return got;
      set({ combine: false });
      return from("member_plans").select(cols).order("symbol");
    };
    const [plans, watches] = await Promise.all([
      read(),
      from("plan_watches").select("symbol, kind, value, set_at, hit_at, hit_text").limit(1000),
    ]);
    const error = plans.error ?? watches.error;
    if (error) { set({ ready: true, broken: MISSING.includes(error.code) ? "Plans are not set up yet: run the member plans migration in Supabase." : "We could not load your plans. Reload the page to try again." }); return; }
    const items: Record<string, Item> = {};
    for (const p of plans.data as Plan[]) { onServer.add(p.symbol); items[p.symbol] = { ...p, rows: [], log: null }; }
    for (const w of watches.data as (Watch & { symbol: string })[]) items[w.symbol]?.rows.push({ kind: w.kind, value: w.value, saved: w.value, set_at: w.set_at, hit_at: w.hit_at, hit_text: w.hit_text });
    set({ ready: true, items });
  }

  /** Saves what changed for one stock. Saves run one after another, so a newer one never loses to an older one. */
  function flush(sym: string): Promise<boolean> {
    clearTimeout(timers.get(sym)); timers.delete(sym);
    const run = line.then(() => push(sym)).catch(() => false);
    line = run;
    return run as Promise<boolean>;
  }
  async function push(sym: string): Promise<boolean> {
    if (!dirty.has(sym)) return onServer.has(sym);
    const item = state.items[sym];
    if (!item) return false;
    dirty.delete(sym);
    set({ save: "saving", problem: "" });
    const fail = (e: { code?: string; message: string }) => { dirty.add(sym); set({ save: "failed", problem: e.code === "P0001" ? e.message : "Not saved. We try again with your next change." }); return false; };
    const plan = await from("member_plans").upsert({ symbol: sym, why: item.why, then_do: item.then_do, emails: item.emails, ...(state.combine ? { together: !!item.together } : {}) }, { onConflict: "user_id,symbol" }).select("why_at, created_at").single();
    if (plan.error) return fail(plan.error);
    onServer.add(sym);
    // A row that is empty or makes no sense is not watched, so the old value may not stay behind.
    const drop = item.rows.filter((r) => r.saved !== null && clean(r.kind, r.value) === null).map((r) => r.kind), gone = removed.get(sym) ?? new Set<WatchKind>();
    const put = item.rows.flatMap((r) => { const value = clean(r.kind, r.value); return value !== null && value !== r.saved ? [{ symbol: sym, kind: r.kind, value }] : []; });
    const out = [...new Set([...drop, ...gone])];
    if (out.length) {
      const { error } = await from("plan_watches").delete().eq("symbol", sym).in("kind", out);
      if (error) return fail(error);
      out.forEach((k) => gone.delete(k));
    }
    let fresh: Watch[] = [];
    if (put.length) {
      const { data, error } = await from("plan_watches").upsert(put, { onConflict: "user_id,symbol,kind" }).select("kind, value, set_at, hit_at, hit_text");
      if (error) return fail(error);
      fresh = data as Watch[];
    }
    change(sym, (i) => ({
      ...i, ...plan.data,
      rows: i.rows.map((r) => { const w = fresh.find((f) => f.kind === r.kind); return w ? { ...w, value: r.value, saved: w.value } : drop.includes(r.kind) ? { ...r, saved: null } : r; }),
    }));
    if (!dirty.has(sym)) set({ save: "saved" });
    return true;
  }
  const removed = new Map<string, Set<WatchKind>>();
  function later(sym: string) {
    dirty.add(sym);
    clearTimeout(timers.get(sym));
    timers.set(sym, setTimeout(() => void flush(sym), WAIT));
  }

  const store = {
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    get: () => state,
    start() {
      if (started) return;
      started = true;
      void load();
      void fetch("/api/alerts/status").then((r) => (r.ok ? r.json() : null)).then((r) => set({ email: r?.email ?? null })).catch(() => {});
    },
    edit(sym: string, patch: Partial<Pick<Plan, "why" | "then_do" | "emails">>) { change(sym, (i) => ({ ...i, ...patch })); later(sym); },
    /** Whether everything has to be true at once. Either way it starts fresh, as in the database. */
    combine(sym: string, together: boolean) {
      if (!!state.items[sym]?.together === together) return;
      change(sym, (i) => ({ ...i, together, rows: i.rows.map((r) => ({ ...r, set_at: new Date().toISOString(), hit_at: null, hit_text: null })) }));
      later(sym);
    },
    /** Sets the value of one thing to watch, adding it when it is new. A new value starts fresh. */
    watch(sym: string, kind: WatchKind, value: string) {
      removed.get(sym)?.delete(kind);
      const row: Row = { kind, value, saved: null, set_at: new Date().toISOString(), hit_at: null, hit_text: null };
      change(sym, (i) => ({ ...i, rows: i.rows.some((r) => r.kind === kind) ? i.rows.map((r) => (r.kind === kind ? { ...row, saved: r.saved } : r)) : [...i.rows, row] }));
      if (clean(kind, value) !== null || state.items[sym].rows.some((r) => r.kind === kind && r.saved !== null)) later(sym);
    },
    unwatch(sym: string, kind: WatchKind) {
      if (state.items[sym]?.rows.some((r) => r.kind === kind && r.saved !== null)) { removed.set(sym, (removed.get(sym) ?? new Set()).add(kind)); later(sym); }
      change(sym, (i) => ({ ...i, rows: i.rows.filter((r) => r.kind !== kind) }));
    },
    /** Reads the record of one stock, once. */
    openLog(sym: string): Promise<void> {
      if (!state.items[sym] || state.items[sym].log) return Promise.resolve();
      if (!logs.has(sym)) logs.set(sym, (async () => {
        const read = (columns: string) => from("plan_log").select(columns).eq("symbol", sym).order("at", { ascending: false }).order("id", { ascending: false }).limit(1000);
        let { data, error } = await read("at, kind, text, price, sure, why");
        if (error?.code === "42703") { set({ reviews: false }); ({ data, error } = await read("at, kind, text, price")); }
        if (error) { logs.delete(sym); return; }
        const old = (data as unknown as Entry[]).reverse().map((e) => ({ ...e, price: e.price == null ? null : Number(e.price) }));
        change(sym, (i) => ({ ...i, log: old }));
      })());
      return logs.get(sym)!;
    },
    /** Adds a line to the record, which only ever grows. */
    async note(sym: string, kind: Exclude<Entry["kind"], "happened">, text: string, m: Moment, extra: Extra = {}): Promise<boolean> {
      await store.openLog(sym);
      if (!onServer.has(sym)) { if (!state.items[sym]) change(sym, (i) => i); dirty.add(sym); }
      if (!(await flush(sym))) return false;
      const price = m.price && m.price > 0 ? m.price : null;
      const row = { symbol: sym, kind, text, price, owned: m.owned, hold_for: m.hold_for };
      let { error } = await from("plan_log").insert({ ...row, ...extra });
      if (error && NO_COLUMN.includes(error.code) && extra.facts) { extra = { ...extra, facts: undefined }; ({ error } = await from("plan_log").insert({ ...row, ...extra })); } // the replay migration has not been run
      if (error && NO_COLUMN.includes(error.code) && kind === "decision") { set({ reviews: false }); extra = {}; ({ error } = await from("plan_log").insert(row)); } // the migration has not been run
      if (error) { set({ save: "failed", problem: "We could not add that to your record. Try again." }); return false; }
      change(sym, (i) => ({ ...i, log: [...(i.log ?? []), { at: new Date().toISOString(), kind, text, price, sure: extra.sure, why: extra.why }] }));
      return true;
    },
    /** Keeps the reason in the record once they are done writing, if it is a new one. */
    async keepReason(sym: string, m: Moment) {
      if (!state.items[sym]?.why.trim()) return;
      await store.openLog(sym);
      const text = state.items[sym]?.why.trim(), item = state.items[sym];
      if (!text || !item.log || lastReason(item)?.text === text || keeping.get(sym) === text) return;
      keeping.set(sym, text);
      if (!(await store.note(sym, "reason", text, m))) keeping.delete(sym);
    },
    /** Answers "Is your reason still true?". What happened before it no longer asks for a look. */
    async answer(sym: string, answer: Answer, m: Moment): Promise<boolean> {
      const hits = state.items[sym]?.rows.map((r) => (r.hit_at ? Date.parse(r.hit_at) + 1 : 0)) ?? [];
      const at = new Date(Math.max(Date.now(), ...hits)).toISOString();
      if (!(await store.note(sym, "answer", ANSWERS[answer], m))) return false;
      const { error } = await from("member_plans").update({ answered_at: at }).eq("symbol", sym);
      if (error) { set({ save: "failed", problem: "We could not save your answer. Try again." }); return false; }
      change(sym, (i) => ({ ...i, answered_at: at }));
      return true;
    },
    async remove(sym: string): Promise<boolean> {
      clearTimeout(timers.get(sym)); timers.delete(sym); dirty.delete(sym);
      const run = line.then(async () => {
        const { error } = await from("member_plans").delete().eq("symbol", sym);
        if (error) { set({ save: "failed", problem: "We could not delete it. Try again." }); return false; }
        onServer.delete(sym); logs.delete(sym); removed.delete(sym); keeping.delete(sym);
        const items = { ...state.items };
        delete items[sym];
        set({ items, save: "" });
        return true;
      });
      line = run.catch(() => false);
      return run;
    },
    /** Saves what is still waiting, for when the page goes away. */
    flushAll() { for (const sym of [...timers.keys()]) void flush(sym); },
  };
  const keeping = new Map<string, string>(); // reasons on their way to the record
  return store;
}
