import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export const FEATURE_KEYS = ["signups", "compare", "csv_import", "price_levels", "research_ai", "news_ai"] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];
export type Features = Record<FeatureKey, boolean>;

export type FeatureRow = { key: FeatureKey; enabled: boolean; label: string; description: string };

const DEFAULTS: Features = { signups: true, compare: true, csv_import: true, price_levels: true, research_ai: false, news_ai: false };

/** Every feature switch with its label, in display order. */
export const getFeatureRows = cache(async (): Promise<FeatureRow[]> => {
  const supabase = await createClient();
  const { data } = await supabase.from("features").select("key, enabled, label, description").order("sort");
  return (data ?? []).filter((r): r is FeatureRow => (FEATURE_KEYS as readonly string[]).includes(r.key));
});

/** Which features are on. A switch that is missing (for example before the migration runs) keeps its default. */
export async function getFeatures(): Promise<Features> {
  const rows = await getFeatureRows();
  return { ...DEFAULTS, ...Object.fromEntries(rows.map((r) => [r.key, r.enabled])) };
}
