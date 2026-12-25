import { NextResponse, type NextRequest } from "next/server";
import { signalAt } from "@/lib/advice/effects";
import { around, shift, until, withDay } from "@/lib/chart-rules/effects";
import { factsAt } from "@/lib/chart-rules/facts";
import { getFeatures } from "@/lib/features";
import { roleById } from "@/lib/chart-rules/ladder";
import { mergePosition } from "@/lib/chart-rules/position";
import { earningsMove } from "@/lib/chart-rules/risk";
import type { Effect, Sig } from "@/lib/events";
import { asRole, type RoleId } from "@/lib/hold";
import type { Tone } from "@/lib/portfolio";
import { getReports } from "@/lib/reports";
import { loadBars } from "@/lib/signal-bars";
import { createClient } from "@/lib/supabase/server";
import { TICKER_RE } from "@/lib/yahoo";

// What an earnings report did, or could do, to the signal of stocks the member owns:
// /api/events/effect?role=medium&e=AAPL:2027-01-28,JPM:2027-01-14 (at most 8 at a time).
// The thinking and the test results are in src/lib/chart-rules/effects.js.

export const maxDuration = 60;
const MAX = 8;

const money = (v: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: v >= 1000 ? 0 : 2 }).format(v);

type Advice = { key: string; title: string; tone: string; rising?: boolean } | null;
const sig = (a: Advice): Sig | null => (a && a.key !== "none" ? { title: a.title, tone: a.tone as Tone } : null);

async function effect(s: string, day: string, role: RoleId, pos: unknown, facts: boolean): Promise<Effect> {
  const [{ src }, reports] = await Promise.all([loadBars(s, role), getReports(s)]);
  const daily = src["1d"] as { t: string; c: number }[], at = around(daily, day);
  if (!at) throw new Error("no prices");
  // A day trader is out by the close, so a report does not change that signal.
  const read = (x: typeof src): Advice => (role === "day" ? null : facts ? factsAt(x, roleById[role], money) : signalAt(x, roleById[role], pos, money));

  if (at.after) {
    const before = read(until(src, at.before.t)), after = read(until(src, at.after.t));
    return { s, day, now: sig(before), done: { move: at.after.c / at.before.c - 1, after: sig(after), shift: shift(before, after) }, ahead: null };
  }
  const now = read(src), usual = earningsMove(daily, reports.past.filter((d) => d < day))?.usual;
  if (!usual) return { s, day, now: sig(now), done: null, ahead: null };
  const price = daily[daily.length - 1].c, low = price * (1 - usual), high = price * (1 + usual);
  const then = (p: number) => {
    const a = now && read(withDay(src, p)), g = sig(a), d = shift(now, a);
    return g && d != null ? { ...g, shift: d } : null;
  };
  return { s, day, now: sig(now), done: null, ahead: { usual, low, high, rise: then(high), fall: then(low) } };
}

export async function GET(req: NextRequest) {
  const db = await createClient();
  const { data: auth } = await db.auth.getClaims();
  if (!auth?.claims?.sub) return NextResponse.json({ error: "Sign in to see your signals." }, { status: 401 });
  const role = asRole(req.nextUrl.searchParams.get("role"));
  if (!role) return NextResponse.json({ error: "Unknown holding time." }, { status: 400 });
  const asked = (req.nextUrl.searchParams.get("e") ?? "").split(",").map((x) => x.split(":")).filter(([s, d]) => TICKER_RE.test(s) && /^\d{4}-\d\d-\d\d$/.test(d ?? "")).slice(0, MAX);
  const symbols = [...new Set(asked.map(([s]) => s))];

  // Row level security limits both to the member's own rows.
  const [typed, imported, { member_plans }] = await Promise.all([
    db.from("holdings").select("symbol, owns, paid, shares, budget").in("symbol", symbols),
    db.from("imported_positions").select("symbol, shares, paid").in("symbol", symbols),
    getFeatures(),
  ]);
  const num = (v: unknown) => (v == null ? null : Number(v));
  const out = await Promise.all(asked.map(async ([s, day]) => {
    const t = typed.data?.find((x) => x.symbol === s), i = imported.data?.find((x) => x.symbol === s);
    const pos = mergePosition(
      t && { owns: t.owns, paid: num(t.paid), shares: num(t.shares), budget: num(t.budget) },
      i && { shares: Number(i.shares), paid: num(i.paid) },
    );
    return pos?.owns ? effect(s, day, role, pos, member_plans).catch(() => null) : null; // the page says it could not be checked
  }));
  return NextResponse.json(out.filter(Boolean), { headers: { "cache-control": "private, no-store" } });
}
