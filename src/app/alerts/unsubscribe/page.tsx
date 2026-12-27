import type { Metadata } from "next";
import Link from "next/link";
import { HOLD } from "@/lib/chart-rules/plain";
import { alertByToken, changesByToken, memberPlanByToken, planByToken, priceAlertByToken, weeklyByToken } from "@/lib/alerts/unsubscribe";
import { visitorByToken } from "@/lib/visitor/run";
import { confirmUnsubscribe } from "./actions";

export const metadata: Metadata = { title: "Stop alerts" };

// Linked from every alert email. Works without signing in: the link's token names one alert.
// A button (not the link itself) turns it off, so mail scanners that open links change nothing.
export default async function UnsubscribePage({ searchParams }: PageProps<"/alerts/unsubscribe">) {
  const { t, done } = await searchParams;
  const token = typeof t === "string" ? t : "";
  if (done === "deleted") {
    return (
      <main className="narrow">
        <h1>Stopped, and your address is deleted</h1>
        <p>You will not get the Sunday email anymore. If you change your mind, sign up again on <Link href="/#sunday">our home page</Link>.</p>
      </main>
    );
  }
  const alert = await alertByToken(token);

  const picked = alert ? null : await priceAlertByToken(token);
  if (picked) {
    return (
      <main className="narrow">
        <h1>Delete your {picked.symbol} price?</h1>
        <p>We will no longer email you when {picked.symbol} falls to ${Number(picked.price).toFixed(2)}.</p>
        <form action={confirmUnsubscribe}>
          <input type="hidden" name="t" value={token} />
          <button type="submit">Delete this price</button>
        </form>
      </main>
    );
  }
  const plan = alert ? null : await planByToken(token);
  if (plan) {
    return (
      <main className="narrow">
        <h1>Stop your {plan.symbol} plan?</h1>
        <p>You will get no more reminders for the next part of {plan.symbol}.</p>
        <form action={confirmUnsubscribe}>
          <input type="hidden" name="t" value={token} />
          <button type="submit">Stop this plan</button>
        </form>
      </main>
    );
  }
  const weekly = alert ? null : await weeklyByToken(token);
  if (weekly && (!weekly.enabled || done === "1")) {
    return (
      <main className="narrow">
        <h1>Weekly email stopped</h1>
        <p>You will not get it anymore. You can turn it back on from <Link href="/account#weekly">your account</Link>.</p>
      </main>
    );
  }
  if (weekly) {
    return (
      <main className="narrow">
        <h1>Stop the weekly email?</h1>
        <p>We will no longer email you on Saturdays about the stocks you own. Your other alerts stay on.</p>
        <form action={confirmUnsubscribe}>
          <input type="hidden" name="t" value={token} />
          <button type="submit">Stop the weekly email</button>
        </form>
      </main>
    );
  }
  const changes = alert ? null : await changesByToken(token);
  if (changes && (!changes.enabled || done === "1")) {
    return (
      <main className="narrow">
        <h1>Morning email stopped</h1>
        <p>You will not get it anymore. You can turn it back on from <Link href="/account#changes">your account</Link>.</p>
      </main>
    );
  }
  if (changes) {
    return (
      <main className="narrow">
        <h1>Stop the morning email?</h1>
        <p>We will no longer email you when something important changed in your stocks. Your other alerts stay on.</p>
        <form action={confirmUnsubscribe}>
          <input type="hidden" name="t" value={token} />
          <button type="submit">Stop the morning email</button>
        </form>
      </main>
    );
  }
  if (!alert && (await visitorByToken(token))) {
    return (
      <main className="narrow">
        <h1>Stop the Sunday email?</h1>
        <p>We also delete your address.</p>
        <form action={confirmUnsubscribe}>
          <input type="hidden" name="t" value={token} />
          <button type="submit">Stop and delete</button>
        </form>
      </main>
    );
  }
  const own = alert ? null : await memberPlanByToken(token);
  if (own && own.emails && done !== "1") {
    return (
      <main className="narrow">
        <h1>Stop emails about {own.symbol}?</h1>
        <p>We will no longer email you when something in your {own.symbol} plan happens. Your plan stays, and we still note what happens there.</p>
        <form action={confirmUnsubscribe}>
          <input type="hidden" name="t" value={token} />
          <button type="submit">Stop these emails</button>
        </form>
      </main>
    );
  }
  if (own) {
    return (
      <main className="narrow">
        <h1>Emails stopped</h1>
        <p>You will not get more emails about your {own.symbol} plan. Turn them back on under <Link href={`/charts#${encodeURIComponent(own.symbol)}`}>your plan for {own.symbol}</Link>.</p>
      </main>
    );
  }
  if (!alert && done === "1") {
    return (
      <main className="narrow">
        <h1>Done</h1>
        <p>You will not get more emails about it. You can manage your alerts from <Link href="/account#alerts">your account</Link>.</p>
      </main>
    );
  }
  if (!alert) {
    return (
      <main className="narrow">
        <h1>Link not recognised</h1>
        <p>This alert may have been deleted. You can manage your alerts from <Link href="/account#alerts">your account</Link>.</p>
      </main>
    );
  }
  const role = HOLD[alert.role as keyof typeof HOLD] ?? alert.role;
  if (!alert.enabled || done === "1") {
    return (
      <main className="narrow">
        <h1>Alerts stopped</h1>
        <p>You will not get more emails for <b>{alert.symbol}</b> ({role}). Turn them back on in <Link href="/account#alerts">your account</Link>.</p>
      </main>
    );
  }
  return (
    <main className="narrow">
      <h1>Stop alerts for {alert.symbol}?</h1>
      <p>You get an email when {alert.symbol} changes direction, read for “{role}”.</p>
      <form action={confirmUnsubscribe}>
        <input type="hidden" name="t" value={token} />
        <button type="submit">Stop these alerts</button>
      </form>
    </main>
  );
}
