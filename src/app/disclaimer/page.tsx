import type { Metadata } from "next";
import { TERMS, TERMS_VERSION } from "@/lib/terms";

export const metadata: Metadata = { title: "Not investment advice" };

export default function DisclaimerPage() {
  return (
    <main className="narrow">
      <h1>Not investment advice</h1>
      <p style={{ whiteSpace: "pre-line" }}>{TERMS}</p>
      <p>Our research on a stock is the same for every member. It does not know your situation.</p>
      <p className="muted">In use since {new Date(TERMS_VERSION.slice(0, 10)).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" })}.</p>
    </main>
  );
}
