import "server-only";
import { createClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import stocks from "../../data/scorecard/stocks.json";
import { groupWords } from "@/lib/chart-rules/company.js";
import { answersOf, EVERY, FIND_VERSION, type Stock } from "@/lib/chart-rules/find.js";
import { readRisk } from "@/lib/chart-rules/risk.js";
import { getCompanyFigures, getCompanyRating } from "@/lib/company-rating";
import { supabasePublishableKey, supabaseUrl } from "@/lib/env";
import { nyToday } from "@/lib/events";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchCloses, TtlCache } from "@/lib/yahoo";

// "Find stocks": the answers to the questions in chart-rules/find.js for the stocks of the scorecard, and how
// earlier lists did. Everything here is the same for everyone; nothing about a member is read.

const STOCKS = stocks as [string, string][];

/** "Calm" to "Very bumpy" for every stock, from the closes. Worked out once in half a day for the whole site. */
export const getRides = unstable_cache(async () => {
  const symbols = STOCKS.map(([s]) => s), out: Record<string, number> = {};
  const parts = Array.from({ length: Math.ceil(symbols.length / 20) }, (_, i) => symbols.slice(i * 20, i * 20 + 20));
  for (let i = 0; i < parts.length; i += 6) {
    for (const got of await Promise.all(parts.slice(i, i + 6).map((p) => fetchCloses(p).catch(() => fetchCloses(p)))))
      for (const [s, { closes }] of got) {
        const daily = [...closes].map(([t, c]) => ({ t, c })), risk = daily.length ? readRisk(daily, daily.at(-1)!.c) : null;
        if (risk) out[s] = risk.step;
      }
  }
  return out;
}, ["find-rides", String(FIND_VERSION)], { revalidate: 12 * 3600 });

/** The answers for every stock. `rides` when they are known already. */
async function answers(rides: Record<string, number>): Promise<Stock[]> {
  const today = nyToday();
  return Promise.all(STOCKS.map(async ([s, name]) => {
    const [rating, company] = await Promise.all([getCompanyRating(s).catch(() => null), getCompanyFigures(s).catch(() => null)]);
    return { s, name, about: rating?.industry ? about(rating.industry) : "", ...answersOf({ ride: rides[s] ?? null, rating, figures: company?.figures ?? null }, today) };
  }));
}
/** "Chips" -> "Chip and electronics" */
export function about(industry: string) {
  const w = groupWords(industry).replace(/ companies$/, "");
  return w.startsWith("companies that") ? "" : w[0].toUpperCase() + w.slice(1);
}

/** All stocks, in the order of the alphabet. `rides` is false when the prices could not be loaded. */
export async function getFindList(): Promise<{ stocks: Stock[]; rides: boolean }> {
  const rides = await getRides().catch(() => null);
  const list = await answers(rides ?? {});
  return { stocks: list.sort((a, b) => a.name.localeCompare(b.name, "en")), rides: rides !== null };
}

/** Saves this week's answers next to the ranges of the scorecard, for the same day. Called by its job. */
export async function saveFound(day: string, rides: Record<string, number>): Promise<number> {
  const rows = (await answers(rides)).filter((x) => x.s in rides).map(({ s, yes, known }) => ({ symbol: s, made_on: day, yes, known, version: FIND_VERSION }));
  const { error } = await createAdminClient().from("found_stocks").upsert(rows, { onConflict: "symbol,made_on", ignoreDuplicates: true });
  if (error && !["42P01", "PGRST205"].includes(error.code)) throw new Error(error.message); // without its migration there is nothing to save
  return error ? 0 : rows.length;
}

export type FoundScore = {
  /** weeks saved, and the first */ saved_weeks: number; first_day: string | null;
  /** weeks whose three months are over */ weeks: number; /** stocks on the list in a usual week */ stocks: number | null;
  /** what the usual stock on the list, and of all, was worth after three months, as a part of the starting price */ list: number | null; everyone: number | null;
  /** weeks in which the list did better */ better: number;
};
const scores = new TtlCache<FoundScore>(10 * 60_000, EVERY + 1);
/** How the lists with these answers did. Null when that cannot be read, for example before the migration is run. */
export async function getFoundScore(want: number): Promise<FoundScore | null> {
  const key = String(want), hit = scores.get(key);
  if (hit) return hit;
  // as a visitor, without anyone's session: everyone sees the same
  const { data, error } = await createClient(supabaseUrl(), supabasePublishableKey(), { auth: { autoRefreshToken: false, persistSession: false } }).rpc("found_score", { want });
  const got = (data as FoundScore[] | null)?.[0];
  if (error || !got) return null;
  scores.set(key, got);
  return got;
}
