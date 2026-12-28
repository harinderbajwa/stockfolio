import type { RoleId } from "@/lib/hold";
import type { Outlook } from "@/lib/chart-rules/outlook";

/** What the chart engine knows about the stock on screen. The rest of it is only for the rules in chart-rules. */
export type Facts = {
  sym: string; name: string; now: number; daily: { t: string; c: number }[]; market: { t: string; c: number }[] | null; ride: { low: number; high: number } | null; /** its fall since its high beside the market's; null for the market itself and without market prices */ drop: { since: string; stock: number; market: number; kind: string } | null; /** past prices as far back as their time frame looks, and the likely range ahead for it; null for crypto and imported files */ past: { t: string; c: number }[]; outlook: Outlook | null; /** the same for "What could I lose?", at least a month ahead */ stretch: Outlook | null; fundItself: boolean;
  L: { role: RoleId }; /** whether they own it, or null when they have not said. How many and what they paid are on Portfolio only */ pos: { owns: boolean } | null; /** their answers about owning stocks are loaded */ answered: boolean; /** crypto or an imported file */ basic: boolean; /** an imported file */ own: boolean; loading: boolean;
  about: (v: number) => string; next: string | null; info?: unknown; rating?: unknown; /** the answer of /api/company: undefined while it loads, "failed" when it did not */ compared?: unknown;
};
