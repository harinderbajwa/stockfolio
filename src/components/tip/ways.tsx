import Link from "next/link";
import styles from "@/components/find/find.module.css";

/** The two things to check, on top of both pages. */
export function TipWays({ open }: { open: "tip" | "rule" }) {
  return (
    <nav className={styles.ways} aria-label="What to check">
      <Link href="/tip" aria-current={open === "tip" ? "page" : undefined}>Check a tip</Link>
      <Link href="/tip/rule" aria-current={open === "rule" ? "page" : undefined}>Test a rule</Link>
    </nav>
  );
}
