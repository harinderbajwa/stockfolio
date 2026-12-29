// One line drawing for each kind of news in "This week" (24 by 24). What is not here gets the sheet of paper.
const DRAW: Record<string, string> = {
  strike: "M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.9 2.9M15.5 15.5l2.9 2.9M5.6 18.4l2.9-2.9M15.5 8.5l2.9-2.9M9.5 12a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0",
  percent: "M6 18 18 6M5 7.5a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M14 16.5a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0",
  spark: "M12 4l1.8 5.2L19 11l-5.2 1.8L12 18l-1.8-5.2L5 11l5.2-1.8zM19 16v4M17 18h4",
  chip: "M8.500 7h7A1.500 1.500 0 0 1 17 8.500v7a1.500 1.500 0 0 1-1.500 1.500h-7A1.500 1.500 0 0 1 7 15.500v-7A1.500 1.500 0 0 1 8.500 7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4M9.500 9.500l5 5",
  people: "M5 8a3 3 0 1 0 6 0 3 3 0 1 0-6 0M14.500 9a2.500 2.500 0 1 0 5 0 2.500 2.500 0 1 0-5 0M3 20c0-4 2-6 5-6s5 2 5 6M14 14.500c4-1 7 1.500 7 5.500",
  person: "M8.500 8a3.500 3.500 0 1 0 7 0 3.500 3.500 0 1 0-7 0M5 20c0-4 3-6 7-6s7 2 7 6",
  tag: "M3 12V4h8l10 10-8 8zM7.500 8v.01",
  money: "M4.500 7h15A1.500 1.500 0 0 1 21 8.500v8a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 16.500v-8A1.500 1.500 0 0 1 4.500 7zM9.500 12.500a2.500 2.500 0 1 0 5 0 2.500 2.500 0 1 0-5 0M6 10v.01M18 15v.01",
  bars: "M4 20V11h4v9M10 20V4h4v16M16 20v-6h4v6M3 20h18",
  drop: "M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z",
  ship: "M4 13h16l-2.500 6h-11zM7 13V9h10v4M12 9V4",
  pill: "M7 17a4.200 4.200 0 0 1 0-6l4-4a4.200 4.200 0 0 1 6 6l-4 4a4.200 4.200 0 0 1-6 0zM9 9l6 6",
  alert: "M12 4 21 20H3zM12 10v4M12 17v.01",
  join: "M4 12h11M11 8l4 4-4 4M20 5v14",
  lock: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3M12 15v2",
  court: "M4 9l8-5 8 5zM6 9v8M10 9v8M14 9v8M18 9v8M4 20h16",
  view: "M3 12c3-5 6-6.500 9-6.500s6 1.500 9 6.500c-3 5-6 6.500-9 6.500S6 17 3 12zM9.500 12a2.500 2.500 0 1 0 5 0 2.500 2.500 0 1 0-5 0",
  box: "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8",
  hand: "M3 8l5-2 4 2 4-2 5 2v7l-3 1-6 4-6-4-3-1zM12 8l-3 4 2 1.500 3-2.500 4 4",
  paper: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6",
};
const OF: Record<string, keyof typeof DRAW> = {
  drug: "pill", recall: "alert", deal: "join", results: "bars", breach: "lock", court: "court", rules: "court", people: "person", jobs: "person", rival: "people", prices: "tag", money: "money", rating: "view", order: "hand", product: "box", insider: "person",
  "chip export rules": "chip", "interest rates": "percent", inflation: "tag", "jobs figures": "person", "tariffs and trade": "ship", "oil prices": "drop", "the AI trade": "spark", "company earnings": "bars", "the economy": "bars", "worries about banks": "court", "the US budget": "court", "drug prices and rules": "pill",
};
/** @param kind of a company's news, or the reason in the news about the market. A place abroad stands for a conflict there. */
export function NewsIcon({ kind, around }: { kind: string; around: boolean }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={DRAW[OF[kind] ?? (around ? "strike" : "paper")]} /></svg>;
}
