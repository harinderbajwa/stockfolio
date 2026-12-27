import "server-only";
import { createHash } from "node:crypto";
import { BY_HOLDING, HEALTH } from "@/lib/chart-rules/impact";
import { SECTIONS } from "@/app/admin/rules/catalog";
import { LESSONS, SOURCES } from "@/app/admin/rules/lessons";
import { ruleById, RULES } from "@/lib/chart-rules/library";
import { SETTINGS } from "@/lib/chart-rules/settings";
import type { RoleId } from "@/lib/hold";
import { createAdminClient } from "@/lib/supabase/admin";

// Everything the owner's rules page shows about each rule, put together from the files the
// directions and signs are made from, plus the owner's own reviews and notes from the database.

export type Job = "stops" | "feeds" | "points" | "info" | "off";

export type RuleView = {
  id: string;
  name: string;
  does: string;
  job: Job;
  holds: RoleId[];
  why: string | null;
  /** points it adds to the health check, when it counts there */
  points: number | null;
  /** out of 100 health checks, how many would have a different answer without it */
  health: Record<RoleId, number> | null;
  measured: ({ what: string } & Record<RoleId, number>) | null;
  numbers: { label: string; value: string }[];
  technical: { label: string; text: string }[];
  videos: { id: string; title: string }[];
  /** changes when the rule or one of its numbers changes */
  version: string;
};

export type RuleSection = { id: string; title: string; intro: string; groups: { title: string; rules: RuleView[] }[] };

export type Review = { note: string; reviewedAt: string | null; version: string | null };

type Entry = { id: string; name?: string; does: string; job: string; holds: string[]; why?: string; health?: boolean };
type LibraryRule = { name: string; weight: number; summary: string; detect: string; read: string; invalidate: string; caveat: string; sources: string[] };

function shown(value: number, unit: string): string {
  if (unit === "%") return `${+(value * 100).toFixed(1)}%`;
  if (unit === "x") return `${value} times`;
  return `${value} ${value === 1 ? unit.replace(/s$/, "") : unit}`;
}

function view(e: Entry): RuleView {
  const rule = (ruleById as Record<string, object | undefined>)[e.id];
  const lib = rule && ({ ...rule, ...(LESSONS as Record<string, object>)[e.id] } as LibraryRule);
  const settings = Object.values(SETTINGS).filter((s) => s.rule === e.id);
  const counts = e.job === "points" || !!e.health;
  const technical = lib
    ? [["In trading terms", lib.summary], ["How it is found", lib.detect], ["What it suggests", lib.read], ["What proves it wrong", lib.invalidate], ["Its limits", lib.caveat]]
        .filter(([, text]) => !/^(Not applicable|None)\.$/.test(text))
        .map(([label, text]) => ({ label, text }))
    : [];
  return {
    id: e.id,
    name: e.name ?? lib?.name ?? e.id,
    does: e.does,
    job: e.job as Job,
    holds: e.holds as RoleId[],
    why: e.why ?? null,
    points: counts ? (lib?.weight ?? 1) : null,
    health: counts ? ((HEALTH as Record<string, Record<RoleId, number>>)[e.id] ?? null) : null,
    measured: (BY_HOLDING as Record<string, { what: string } & Record<RoleId, number>>)[e.id] ?? null,
    numbers: settings.map((s) => ({ label: s.label, value: shown(s.value, s.unit) })),
    technical,
    videos: (lib?.sources ?? []).map((id) => ({ id, title: (SOURCES as Record<string, { title: string }>)[id]?.title ?? id })),
    version: createHash("sha256")
      .update(JSON.stringify([e.does, e.job, lib?.summary, lib?.detect, lib?.weight, settings.map((s) => [s.label, s.value])]))
      .digest("hex")
      .slice(0, 16),
  };
}

/** Every rule, sorted into sections and groups. A rule the catalog misses gets a section of its own. */
export function ruleSections(): RuleSection[] {
  const sections: RuleSection[] = SECTIONS.map((s) => ({ id: s.id, title: s.title, intro: s.intro, groups: s.groups.map((g) => ({ title: g.title, rules: g.rules.map(view) })) }));
  const known = new Set(sections.flatMap((s) => s.groups.flatMap((g) => g.rules.map((r) => r.id))));
  const rest = RULES.filter((r) => !known.has(r.id));
  if (rest.length) {
    sections.push({
      id: "unsorted", title: "Not sorted yet", intro: "New rules that still need a place in one of the groups above.",
      groups: [{ title: "New", rules: rest.map((r) => view({ id: r.id, does: (LESSONS as Record<string, { summary: string }>)[r.id].summary, job: r.auto === "no" ? "off" : "info", holds: ["day", "short", "medium", "long"] })) }],
    });
  }
  return sections;
}

/** The current version of one rule, or null when there is no such rule. */
export function ruleVersion(id: string): string | null {
  return ruleSections().flatMap((s) => s.groups.flatMap((g) => g.rules)).find((r) => r.id === id)?.version ?? null;
}

/** The owner's reviews by rule id, or null until the migration has been run. Call after requireAdmin(). */
export async function getReviews(): Promise<Record<string, Review> | null> {
  const { data, error } = await createAdminClient().from("rule_reviews").select("rule_id, note, reviewed_at, reviewed_version");
  if (error) {
    if (["42P01", "PGRST205"].includes(error.code)) return null;
    throw new Error(`Could not read the rule reviews: ${error.message}`);
  }
  return Object.fromEntries(data.map((r) => [r.rule_id as string, { note: r.note as string, reviewedAt: r.reviewed_at as string | null, version: r.reviewed_version as string | null }]));
}
