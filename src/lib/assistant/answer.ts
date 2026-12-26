import type { WatchKind } from "@/lib/plans";

/** One answer of the portfolio assistant. Every sentence in it is written beforehand; only names and figures are filled in. */
export type Answer = {
  title: string;
  /** the result itself, in the largest type */ big?: { text: string; label: string; tone?: "pos" | "neg" };
  lines?: { /** opens its chart */ stock?: string; label: string; text: string; sub?: string; tone?: "pos" | "neg" }[];
  /** the member's own words */ quote?: { text: string; label: string }[];
  /** a sentence below it */ says?: string;
  /** what is left out and how it is worked out, under Details */ notes?: string[];
  links?: { text: string; href: string }[];
  /** an alert that is set only once they press the button */ confirm?: { stock: string; kind: WatchKind; value: string; text: string; /** the one it would replace */ old?: string };
};
/** Questions to pick from, also shown when we did not understand one. */
export const EXAMPLES = ["Show my ten largest holdings", "How much is in chip stocks?", "What did I buy and sell in the last six months?", "Which stocks report soon?", "What if chip stocks fell 20%?", "How did I do against the S&P 500?"];
