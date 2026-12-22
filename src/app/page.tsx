import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getFeatures } from "@/lib/features";
import styles from "./home.module.css";

export default async function Home() {
  if (await getCurrentUser()) redirect("/charts");
  const { signups } = await getFeatures();
  return (
    <main className="wrap">
      <section className={styles.hero}>
        <h1>Charts and signals for the stocks you follow</h1>
        <p className={styles.lede}>
          Candlesticks with volume, moving averages, Bollinger Bands, RSI, MACD and stochastics. Compare tickers,
          mark price levels, and read a plain-English summary of trend and momentum.
        </p>
        <p className={styles.ctas}>
          {signups && <Link href="/signup" className="btn primary">Create a free account</Link>}
          <Link href="/login" className={signups ? "btn" : "btn primary"}>Log in</Link>
        </p>
      </section>
      <section className={styles.points}>
        <div><h2>Five years of daily prices</h2><p>Apple, Microsoft, NVIDIA, Amazon, Alphabet, Meta, Tesla, JPMorgan, SPY, QQQ and Bitcoin.</p></div>
        <div><h2>Your own data</h2><p>Import a CSV from your broker, Yahoo or Stooq and chart it with the same tools.</p></div>
        <div><h2>Signals in plain words</h2><p>Golden and death crosses, overbought and oversold readings, squeezes and 52-week extremes.</p></div>
      </section>
      <p className={styles.fine}>For information only. Not investment advice.</p>
    </main>
  );
}
