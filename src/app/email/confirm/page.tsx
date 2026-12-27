import type { Metadata } from "next";
import Link from "next/link";
import { visitorByToken } from "@/lib/visitor/run";
import { confirmSunday } from "./actions";

export const metadata: Metadata = { title: "Sunday email", robots: { index: false } };

// Linked from the first email to a visitor. A button (not the link itself) confirms, because mail scanners open links.
export default async function ConfirmPage({ searchParams }: PageProps<"/email/confirm">) {
  const { t } = await searchParams, token = typeof t === "string" ? t : "";
  const v = await visitorByToken(token);
  if (!v) {
    return (
      <main className="narrow">
        <h1>This link no longer works</h1>
        <p>It works for about a week. You can sign up again on <Link href="/#sunday">our home page</Link>.</p>
      </main>
    );
  }
  if (v.confirmed) {
    return (
      <main className="narrow">
        <h1>Done. See you on Sunday</h1>
        <p>Every email has a link that stops it and deletes your address.</p>
        <p><Link href="/#tests">See what we tested so far</Link></p>
      </main>
    );
  }
  return (
    <main className="narrow">
      <h1>One minute about stocks, every Sunday</h1>
      <form action={confirmSunday}>
        <input type="hidden" name="t" value={token} />
        <button type="submit" className="primary">Yes, send it to me</button>
      </form>
    </main>
  );
}
