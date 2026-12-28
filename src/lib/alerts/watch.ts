import "server-only";

import { groupFor } from "@/lib/chart-rules/group";
import { getCompanyRating } from "@/lib/company-rating";
import { siteUrl } from "@/lib/env";
import { getFilings } from "@/lib/filings";
import { newestFigures } from "@/lib/newest-figures";
import { neat, usd, type WatchKind } from "@/lib/plans";
import { belowHigh, firstFall, trueNow, waiting } from "@/lib/watching.mjs";
import { getDaily } from "@/lib/prices";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchIndustry, fetchReportsOf, splitsSince } from "@/lib/yahoo";
import { emailConfigured, sendMail } from "./email";
import { activeEmail } from "./prices";
import { renderPlanMail } from "./plan-email";
import { nyClock } from "./rules";

// The daily look at what members asked us to watch in their plans. Called by /api/cron/plans after the
// close. It notes what happened, adds it to the member's record, and sends one email per plan.

type PlanRow = { user_id: string; symbol: string; why: string; then_do: string; why_at: string; emails: boolean; together?: boolean; unsubscribe_token: string };
type WatchRow = { user_id: string; symbol: string; kind: WatchKind; value: string; set_at: string; hit_at: string | null; hit_text: string | null; hit_ref: string | null; mailed_at: string | null };
type Hit = { text: string; ref: string };
export type WatchReport = { plans: number; stocks: number; happened: number; sent: number; left: number; errors: string[] };

const AT_ONCE = 4;
/** These come back: the next report or change counts again. The others happen once, until the member sets them again. */
const REPEATS: WatchKind[] = ["sales", "grows", "boss", "ask"];
/** An email that could not go out is tried again for this long. */
const LATE = 4 * 86_400_000;

const date = (d: string | Date) => new Date(typeof d === "string" && d.length === 10 ? `${d}T12:00:00Z` : d).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: typeof d === "string" && d.length === 10 ? "UTC" : "America/New_York" });
/** Rows by one of their values, in the order they came. */
function groups<T>(rows: T[], key: (x: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) out.set(key(r), [...(out.get(key(r)) ?? []), r]);
  return out;
}
const once = <T,>(get: () => Promise<T>) => { let p: Promise<T> | undefined; return () => (p ??= get()); };

/** All rows of a table, a page at a time. Null until its migration has been run. */
async function readAll<T>(db: ReturnType<typeof createAdminClient>, table: string, cols: string, order: string[], /** a column that may not be there yet */ newer = ""): Promise<T[] | null> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    let q = db.from(table).select(newer ? `${cols}, ${newer}` : cols);
    for (const o of order) q = q.order(o);
    const { data, error } = await q.range(from, from + 999);
    if (error) {
      if (["42P01", "PGRST205"].includes(error.code)) return null;
      if (newer && error.code === "42703") return readAll<T>(db, table, cols, order);
      throw new Error(`Could not read ${table}: ${error.message}`);
    }
    out.push(...(data as T[]));
    if (data.length < 1000) return out;
  }
}

/** The first trading day that closed after they set a price. */
const firstDay = (setAt: Date) => { const c = nyClock(setAt); return { day: c.date, after: c.minutes >= 16 * 60 }; };

/** What is known about one stock, each part loaded at most once. */
function look(sym: string, today: string) {
  const daily = once(async () => (await getDaily(sym)).rows.map((r) => ({ t: r[0] as string, c: r[4] as number })));
  const company = once(() => newestFigures(sym));
  const filings = once(async () => { const c = await company(); return c ? (await getFilings(c.cik)).filings : null; });
  const rating = once(() => getCompanyRating(sym));
  const reports = once(() => fetchReportsOf([sym], new Date(Date.parse(today) - 20 * 86_400_000).toISOString().slice(0, 10), today));
  const market = once(async () => (await getDaily("SPY")).rows.map((r) => ({ t: r[0] as string, c: r[4] as number })));
  const growthNow = async () => {
    const f = (await company())?.figures;
    return f && f.quarter != null && f.quarterBefore! > 0 ? { end: f.end, filed: f.filed, growth: (f.quarter / f.quarterBefore! - 1) * 100 } : null;
  };
  const reported = (filed: string, growth: number, value: string) => `Its report of ${date(filed)} shows sales ${growth < 0 ? "down" : "up"} ${Math.abs(growth).toFixed(1)}% on a year ago. You set ${value}%.`;
  const fell = (t: string, fall: number, value: string) => `The S&P 500 was ${fall.toFixed(1)}% below its high on ${date(t)}. You set ${value}%.`;
  return {
    daily,
    async check(w: WatchRow): Promise<Hit | { value: string } | null> {
      const set = new Date(w.set_at), since = firstDay(set);
      if (w.kind === "below" || w.kind === "above") {
        const split = await splitsSince(sym, set);
        if (split !== 1) return { value: String(+(Number(w.value) / split).toFixed(4)) }; // every share is worth less without anyone losing money
        const at = Number(w.value), hit = (await daily()).find((b) => (since.after ? b.t > since.day : b.t >= since.day) && (w.kind === "below" ? b.c < at : b.c > at));
        return hit ? { ref: hit.t, text: `It closed at ${usd(hit.c)} on ${date(hit.t)}, ${w.kind} your ${neat(at)}.` } : null;
      }
      if (w.kind === "date") return w.value <= today ? { ref: w.value, text: `It is ${date(w.value)}, the day you picked.` } : null;
      if (w.kind === "letter") {
        const r = await rating();
        return r?.letter && r.letter >= w.value ? { ref: r.asOf, text: `Our company letter is ${r.letter}. You asked to look again at ${w.value}.` } : null;
      }
      if (w.kind === "sales" || w.kind === "grows") {
        const s = await growthNow();
        if (!s || s.filed <= since.day || s.end === w.hit_ref) return null;
        return trueNow(w.kind, w.value, { sales: s.growth, today }) ? { ref: s.end, text: reported(s.filed, s.growth, w.value) } : null;
      }
      if (w.kind === "market") {
        const hit = firstFall(await market(), Number(w.value), (t: string) => (since.after ? t > since.day : t >= since.day));
        return hit ? { ref: hit.t, text: fell(hit.t, hit.fall, w.value) } : null;
      }
      const from = Math.max(set.getTime(), w.hit_at ? Date.parse(w.hit_at) : 0) / 1000, list = await filings();
      if (w.kind === "boss") {
        const f = list?.filter((x) => x.boss && x.at > from && x.url !== w.hit_ref)[0];
        return f ? { ref: f.url, text: `It told the SEC on ${date(new Date(f.at * 1000))} about a change of directors or top managers.` } : null;
      }
      const said = list?.find((x) => x.results && x.at > from), day = said ? nyClock(new Date(said.at * 1000)).date
        : (await reports()).findLast((r) => r.actual !== null && r.day > nyClock(new Date(from * 1000)).date)?.day;
      // the calendar and the SEC can name one report a day apart
      return day && !(w.hit_ref && Date.parse(day) - Date.parse(w.hit_ref) < 20 * 86_400_000) ? { ref: day, text: `It reported on ${date(day)}. You wanted to ask yourself: “${w.value}”` } : null;
    },
    /** The same for a plan that waits for everything at once: is it true at the last close, whenever it became true? */
    async stands(w: WatchRow): Promise<Hit | { value: string } | null> {
      if (w.kind === "below" || w.kind === "above") {
        const found = await this.check(w), last = (await daily()).at(-1);
        if (!found || "value" in found || !last) return found;
        return trueNow(w.kind, w.value, { price: last.c, today }) ? { ref: last.t, text: `It closed at ${usd(last.c)} on ${date(last.t)}, ${w.kind} your ${neat(Number(w.value))}.` } : null;
      }
      if (w.kind === "sales" || w.kind === "grows") {
        const s = await growthNow();
        return s && trueNow(w.kind, w.value, { sales: s.growth, today }) ? { ref: s.end, text: reported(s.filed, s.growth, w.value) } : null;
      }
      if (w.kind === "market") {
        const rows = await market(), fall = belowHigh(rows);
        return fall !== null && trueNow(w.kind, w.value, { market: fall, today }) ? { ref: rows.at(-1)!.t, text: fell(rows.at(-1)!.t, fall, w.value) } : null;
      }
      return this.check(w);
    },
  };
}

type Bars = { t: string; c: number }[];
const move = (rows: Bars, day: string) => { const a = rows.findLast((b) => b.t <= day), b = rows.at(-1); return a && b ? b.c / a.c - 1 : null; };
const moved = (v: number) => (Math.abs(v) < 0.0005 ? "did not move" : `${v < 0 ? "fell" : "rose"} ${(Math.abs(v) * 100).toFixed(Math.abs(v) < 0.0995 ? 1 : 0)}%`);

/** "CRDO fell 35%. The S&P 500 fell 6.5%, and chip stocks fell 15%.": plain facts since they wrote the reason. */
async function sinceThen(sym: string, daily: Bars, day: string): Promise<string> {
  const own = move(daily, day);
  if (own == null || daily.at(-1)!.t <= day) return "";
  const of = async (s: string) => move((await getDaily(s)).rows.map((r) => ({ t: r[0] as string, c: r[4] as number })), day);
  const spy = sym === "SPY" ? null : await of("SPY").catch(() => null);
  const g = await fetchIndustry(sym).then((i) => i && groupFor(i.sector, i.industry)).catch(() => null), group = g && g.fund !== sym ? await of(g.fund).catch(() => null) : null;
  return `${sym} ${moved(own)}.${spy == null ? "" : ` The S&P 500 ${moved(spy)}${group == null ? "" : `, and ${g!.name} ${moved(group)}`}.`}`;
}

export async function runPlans(opts: { now?: Date; seconds?: number } = {}): Promise<WatchReport> {
  const began = Date.now(), budget = (opts.seconds ?? 240) * 1000, now = opts.now ?? new Date(), today = nyClock(now).date;
  const report: WatchReport = { plans: 0, stocks: 0, happened: 0, sent: 0, left: 0, errors: [] };
  const db = createAdminClient();
  const [plans, watches] = await Promise.all([
    readAll<PlanRow>(db, "member_plans", "user_id, symbol, why, then_do, why_at, emails, unsubscribe_token", ["user_id", "symbol"], "together"),
    readAll<WatchRow>(db, "plan_watches", "user_id, symbol, kind, value, set_at, hit_at, hit_text, hit_ref, mailed_at", ["user_id", "symbol", "kind"]),
  ]);
  if (!plans || !watches) return report;
  report.plans = plans.length;
  const bySymbol = groups(watches, (w) => w.symbol), site = siteUrl();

  const save = (w: WatchRow, to: { value: string } | Pick<WatchRow, "hit_at" | "hit_text" | "hit_ref" | "mailed_at">) => {
    const q = db.from("plan_watches").update(to).eq("user_id", w.user_id).eq("symbol", w.symbol).eq("kind", w.kind).eq("value", w.value);
    return (w.hit_at ? q.eq("hit_at", w.hit_at) : q.is("hit_at", null)).select("kind"); // so that two overlapping runs cannot both note it
  };
  const noted = (hit: Hit) => ({ hit_at: now.toISOString(), hit_text: hit.text, hit_ref: hit.ref, mailed_at: null });

  /** A plan that waits until everything is true at once. It says so once, until they change one of the things. */
  async function allOf(sym: string, rows: WatchRow[], stock: ReturnType<typeof look>) {
    if (!waiting(rows)) return;
    const done: WatchRow[] = [];
    try {
      const found: Hit[] = [];
      let all = true;
      for (const w of rows) {
        const hit = await stock.stands(w);
        if (hit && "value" in hit) { await save(w, hit); all = false; } // a split: the new price counts from the next run
        else if (hit) found.push(hit);
        else all = false;
      }
      if (!all) return;
      for (const [i, w] of rows.entries()) {
        const before = { ...w }, { data, error } = await save(w, noted(found[i]));
        if (error) throw new Error(error.message);
        if (!data?.length && !i) return; // another run has it, or they just changed it
        if (!data?.length) throw new Error("changed meanwhile, so it is checked again next time");
        done.push(before);
        Object.assign(w, noted(found[i]));
      }
    } catch (e) {
      // Half of it noted would look as if only that half had happened.
      for (const old of done) {
        const w = rows.find((r) => r.kind === old.kind)!, back = { hit_at: old.hit_at, hit_text: old.hit_text, hit_ref: old.hit_ref, mailed_at: old.mailed_at };
        await save(w, back);
        Object.assign(w, back);
      }
      report.errors.push(`${sym} all together: ${e instanceof Error ? e.message : "failed"}`);
      return;
    }
    report.happened++;
    const price = await stock.daily().then((d) => d.at(-1)?.c ?? null, () => null);
    await db.from("plan_log").insert({ user_id: rows[0].user_id, symbol: sym, kind: "happened", text: `All at once: ${rows.map((w) => w.hit_text).join(" ")}`.slice(0, 2000), price });
  }

  async function one(sym: string, list: WatchRow[]) {
    const stock = look(sym, today), waits = new Set(plans!.filter((p) => p.symbol === sym && p.together).map((p) => p.user_id));
    const joint = [...groups(list.filter((w) => waits.has(w.user_id)), (w) => w.user_id).values()].filter((rows) => rows.length > 1);
    for (const rows of joint) await allOf(sym, rows, stock);
    for (const w of list) {
      if (joint.some((rows) => rows.includes(w))) continue;
      if (w.hit_at && !REPEATS.includes(w.kind)) continue;
      try {
        const hit = await stock.check(w);
        if (!hit) continue;
        const { data, error } = await save(w, "value" in hit ? hit : noted(hit));
        if (error) throw new Error(error.message);
        if (!data?.length || "value" in hit) continue;
        Object.assign(w, noted(hit));
        report.happened++;
        const price = await stock.daily().then((d) => d.at(-1)?.c ?? null, () => null);
        await db.from("plan_log").insert({ user_id: w.user_id, symbol: sym, kind: "happened", text: hit.text, price });
      } catch (e) {
        report.errors.push(`${sym} ${w.kind}: ${e instanceof Error ? e.message : "failed"}`);
      }
    }
    if (!emailConfigured()) return;
    for (const [user, all] of groups(list, (w) => w.user_id)) {
      const news = all.filter((w) => w.hit_at && !w.mailed_at && now.getTime() - Date.parse(w.hit_at) < LATE), p = plans!.find((x) => x.user_id === user && x.symbol === sym);
      if (!news.length || !p?.emails || (p.together && all.length > 1 && waiting(all))) continue;
      const mark = (at: string | null) => db.from("plan_watches").update({ mailed_at: at }).eq("user_id", user).eq("symbol", sym).in("kind", news.map((w) => w.kind));
      try {
        const to = await activeEmail(db, user, now);
        if (!to) continue;
        const daily = await stock.daily().catch(() => [] as Bars), wrote = nyClock(new Date(p.why_at)).date;
        const since = daily.length ? await sinceThen(sym, daily, wrote).catch(() => "") : "";
        const { data: claimed } = await mark(now.toISOString()).is("mailed_at", null).select("kind"); // claim it first, so it is sent once
        if (!claimed?.length) continue;
        const unsubscribeUrl = `${site}/alerts/unsubscribe?t=${p.unsubscribe_token}`;
        const mail = renderPlanMail({ symbol: sym, happened: news.map((w) => w.hit_text!), together: !!p.together && news.length > 1, why: p.why, thenDo: p.then_do, wrote: date(new Date(p.why_at)), since, site, unsubscribeUrl });
        try {
          await sendMail({ to, ...mail, unsubscribeUrl, oneClickUrl: `${site}/api/alerts/unsubscribe?t=${p.unsubscribe_token}` });
          report.sent++;
        } catch (e) {
          await mark(null); // so the next run tries again
          throw e;
        }
      } catch (e) {
        report.errors.push(`${sym} plan email: ${e instanceof Error ? e.message : "failed"}`);
      }
    }
  }

  const todo = [...bySymbol];
  let i = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (i < todo.length && Date.now() - began < budget) { report.stocks++; await one(...todo[i++]); } }));
  report.left = todo.length - i;
  return report;
}
