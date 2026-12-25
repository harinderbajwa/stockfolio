import { listed, sharedReasons } from "@/lib/shared-reasons";
import type { Item } from "./plan-store";

/** Under a member's reason: which of their other reasons mention the same thing. */
export function AlsoMentioned({ sym, items }: { sym: string; items: Record<string, Item> }) {
  const seen = sharedReasons(Object.values(items).map((i) => ({ s: i.symbol, why: i.why }))).filter((x) => x.in.includes(sym));
  return seen.map((x) => <p key={x.in.join()} className="pl-past">You also mention {listed(x.about)} for {listed(x.in.filter((s) => s !== sym))}.</p>);
}
