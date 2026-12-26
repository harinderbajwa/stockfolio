import Link from "next/link";
import { TERMS_SHORT } from "@/lib/terms";

/** The short "not advice" line. Every page that shows a signal or a price range has it. */
export function NotAdvice() {
  return <p className="notadvice">{TERMS_SHORT} <Link href="/disclaimer" prefetch={false}>Read more</Link> · <Link href="/privacy" prefetch={false}>Privacy</Link></p>;
}
