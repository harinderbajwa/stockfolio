import Link from "next/link";
import styles from "./find.module.css";

/** The two ways to look for a stock, on top of both pages. */
export function Ways({ open }: { open: "stocks" | "dividends" }) {
  return (
    <nav className={styles.ways} aria-label="What to look for">
      <Link href="/find" aria-current={open === "stocks" ? "page" : undefined}>Any stock</Link>
      <Link href="/find/dividends" aria-current={open === "dividends" ? "page" : undefined}>Stocks that pay you</Link>
    </nav>
  );
}
