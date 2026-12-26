// The "not advice" wording: the full text people agree to, and the short line on every page with a signal.
// Pure, so the server and the pages can share it.

/** The day of the wording, with a letter after it for a second one on the same day. Raise this whenever TERMS changes. Everyone is then asked to agree again before the next signal they see. */
export const TERMS_VERSION = "2026-12-26";

export const TERMS =
  "Stockfolio provides general information and education about stocks. It is not a registered investment adviser or broker, and nothing here is a recommendation for you personally. Signals and ranges are often wrong, and you can lose money. You make your own investment decisions.\n\nIf you write a plan for a stock, we save it with every reason, answer and decision you give, how sure you were, what our research showed that day, whether you would decide the same again, whether your reason turned out to be true, the date, the price, whether you owned the stock and how long you planned to hold it. Other members cannot see this. We may study it together with other members’ plans, in a way that does not show who wrote what, to see what works and improve Stockfolio. When you delete a plan or your account, its record is deleted too.\n\nIf you replay a trade from a report you uploaded, we save whether you would decide the same again. It is deleted when you remove the report.";

export const TERMS_SHORT = "General information, not advice for you personally. Signals and ranges are often wrong, and you can lose money.";

/** Where someone ticked the box: on the sign-up form, or on the page for members who had not agreed yet. */
export type Place = "sign-up" | "member";
export const PLACES: Record<Place, string> = { "sign-up": "Sign-up form", member: "Asked after signing in" };

/** One time that someone agreed. */
export type Agreed = { version: string; at: string; place?: Place };

/** Every time this person agreed, oldest first, from what is saved with their account. */
export const agreements = (saved: unknown): Agreed[] =>
  Array.isArray(saved) ? saved.filter((x): x is Agreed => typeof x?.version === "string" && typeof x?.at === "string") : [];

export const hasAgreed = (saved: unknown) => agreements(saved).some((x) => x.version === TERMS_VERSION);
