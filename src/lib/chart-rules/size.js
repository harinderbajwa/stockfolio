/** How many past days a move is compared with. */
export const COMPARED = 60;

/**
 * The share of the last 60 days before the last that moved less than the last one did, and how many moved at least as much.
 * @param {number[]} all
 * @returns {{ share: number, more: number, of: number } | null}
 */
export function size(all) {
  const past = all.slice(-COMPARED - 1, -1), now = Math.abs(all.at(-1) ?? NaN);
  if (past.length < COMPARED || !isFinite(now)) return null;
  const more = past.filter(m => Math.abs(m) >= now).length;
  return { share: 1 - more / past.length, more, of: past.length };
}
