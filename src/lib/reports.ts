import "server-only";
import { fetchReports, TtlCache } from "@/lib/yahoo";

// Report days per company with their cache, shared by the Charts and Events pages.

export type Reports = { past: string[]; next: string | null };
const reports = new TtlCache<Reports>(12 * 60 * 60_000);

/** Days of a company's past earnings reports and the next one. Older ones when Yahoo cannot be reached. */
export async function getReports(sym: string): Promise<Reports> {
  const hit = reports.get(sym);
  if (hit) return hit;
  try {
    const got = await fetchReports(sym);
    reports.set(sym, got);
    return got;
  } catch (e) {
    const old = reports.get(sym, true);
    if (old) return old;
    throw e;
  }
}
