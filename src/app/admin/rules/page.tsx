import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { MEASURED, STEPS } from "@/lib/chart-rules/impact";
import { ROLES, TIMEFRAMES } from "@/lib/chart-rules/ladder";
import { HOLD, VIEW_NAMES } from "@/lib/chart-rules/plain";
import type { RoleId } from "@/lib/hold";
import { getReviews, ruleSections } from "@/lib/rule-reviews";
import { RulesBrowser, type Holding } from "./rules-browser";
import admin from "../admin.module.css";

export const metadata: Metadata = { title: "Signal rules" };

export default async function RulesPage() {
  await requireAdmin();
  const reviews = await getReviews();
  const label = (tf: string) => TIMEFRAMES[tf as keyof typeof TIMEFRAMES].label;
  const holdings: Holding[] = ROLES.map((r) => ({
    id: r.id as RoleId,
    name: HOLD[r.id as RoleId],
    charts: [[VIEW_NAMES.bias, label(r.bias)], [VIEW_NAMES.setup, label(r.setup)], [VIEW_NAMES.trigger, label(r.trigger)]],
  }));
  return (
    <main className="wrap">
      <p style={{ margin: "24px 0 0" }}><Link href="/admin">Back to Admin</Link></p>
      <h1 className={admin.title} style={{ marginTop: 8 }}>Signal rules</h1>
      <p className="muted">Every rule behind the directions and signs members see, in the order they are used. Only you can see this page. Reviewing a rule or leaving a note does not change anything members see.</p>
      {!reviews && (
        <p className="notice error">Reviews and notes are not switched on yet. Run <code>supabase/migrations/20261222230000_rule_reviews.sql</code> in the Supabase SQL Editor. You can read the rules without it.</p>
      )}
      <RulesBrowser sections={ruleSections()} reviews={reviews} holdings={holdings} steps={STEPS} measured={MEASURED} />
    </main>
  );
}
