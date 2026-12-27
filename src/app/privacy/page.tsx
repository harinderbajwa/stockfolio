import type { Metadata } from "next";
import Link from "next/link";
import { PRIVACY_DAY } from "@/lib/privacy";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <main className="narrow">
      <h1>Your data</h1>
      <p><b>Your plans and trades are yours.</b> We don’t sell them, we show no ads, and other members can’t see them.</p>

      <h2>What we keep</h2>
      <p>Your name and email. What you type in or upload: stocks, share counts, prices paid, trades, plans, reasons and decisions. Which emails you want, and when you last looked at your portfolio.</p>
      <p>We never keep a broker password, a full account number, or anything else from an uploaded report than your trades and share counts.</p>

      <p>If you only ask for the free Sunday email, we keep your email address, and when you asked and confirmed. Nothing else.</p>

      <h2>Who can see it</h2>
      <p>You. The person who runs Stockfolio can reach the database, and looks at your data only to fix a problem or when the law requires it.</p>
      <p>These companies work for us: Supabase keeps the database, Vercel runs the site, and Resend sends the emails you ask for. If you connect a broker, that broker and the service you approve on its page take part too. To get prices and news we send stock tickers to sources such as Yahoo Finance, never who asked.</p>
      <p>When you ask the AI on Charts a question, the question and our public research on that stock go to Anthropic, the company behind the AI, which can keep them for 30 days. We don’t send who you are, what you own or what you paid. We don’t save the question, only the answer and, for a week, how many you asked in a day.</p>

      <h2>Research</h2>
      <p>Off, unless you say yes on <Link href="/account#data">your account page</Link>. We then only count buttons you chose, never anything you wrote: taking out a name does not make a note anonymous. A number needs at least 20 members behind it. You can stop at any time, and then you no longer count in new numbers.</p>

      <h2>How long</h2>
      <p>Until you delete it. You can delete one plan, your uploaded trades, a broker connection, or your whole account, at once and by yourself.</p>
      <p>After you delete your account, three things can remain: the record that you agreed to our terms, with your name and email, as proof; copies of emails already sent, at Resend; and backups of the database, for up to 30 days.</p>

      <p>For the Sunday email: until you stop it, which deletes your address at once. An address that is never confirmed is deleted within two weeks.</p>

      <h2>Brokers</h2>
      <p>You connect a broker on the broker’s own page. We only read what you own, and we have no way to trade built in. “Disconnect” on your account page deletes our access and everything that came from it. You can also remove Stockfolio in your broker’s settings.</p>

      <h2>Security</h2>
      <p>Everything travels encrypted and is stored encrypted. Access to a broker is encrypted once more, with a key kept outside the database. The database itself checks that members only reach their own data. No outside company has tested our security yet.</p>

      <p className="muted">Last changed {new Date(PRIVACY_DAY).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" })}.</p>
    </main>
  );
}
