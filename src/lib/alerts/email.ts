import "server-only";

// Sends alert emails through Resend's HTTP API (https://resend.com/docs/api-reference/emails/send-email).
// Needs RESEND_API_KEY and ALERTS_FROM_EMAIL. RESEND_API_URL can point elsewhere for tests.

export type Mail = {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Both for emails that someone can stop. */
  unsubscribeUrl?: string;
  oneClickUrl?: string;
};

export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.ALERTS_FROM_EMAIL);
}

export async function sendMail(m: Mail): Promise<void> {
  const url = process.env.RESEND_API_URL || "https://api.resend.com/emails";
  const r = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: process.env.ALERTS_FROM_EMAIL,
      to: [m.to],
      subject: m.subject,
      html: m.html,
      text: m.text,
      headers: m.oneClickUrl ? { "List-Unsubscribe": `<${m.oneClickUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : undefined,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`email provider answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export type AlertMailInput = {
  kind: "signal" | "forming";
  symbol: string;
  name: string;
  roleName: string;
  roleHolds: string;
  title: string;
  summary: string;
  /** Advice for a member who said whether they own the stock; replaces the general wording. */
  advice?: { text: string; note: string; rows: [string, string][] } | null;
  plan: { side: number; entry: string; invalidation: string; targets: string[]; rr: number | null } | null;
  chartUrl: string;
  manageUrl: string;
  unsubscribeUrl: string;
};

/** Subject, HTML and plain text for one alert. The explanation stays on the chart, shown on request. */
export function renderAlert(a: AlertMailInput): { subject: string; html: string; text: string } {
  const lead = a.advice
    ? a.advice.text
    : a.kind === "signal"
      ? `${a.title} on ${a.symbol}: the trigger has fired, so this is the time to act if you trade it.`
      : `${a.title} on ${a.symbol}: price is at the point of interest. Not time to act yet; you will get another email when the trigger fires.`;
  const subject = `${a.title}: ${a.symbol} (${a.roleName.toLowerCase()})`;
  const summary = a.advice ? a.advice.note : a.summary;
  const rows: [string, string][] = a.advice
    ? a.advice.rows
    : a.plan
    ? [
        [a.kind === "signal" ? "Entry" : "Price now", a.plan.entry],
        [a.plan.side > 0 ? "Wrong below" : "Wrong above", a.plan.invalidation],
        ...(a.plan.targets.length ? [["Targets", a.plan.targets.join(", ")] as [string, string]] : []),
        ...(a.plan.rr != null ? [["Reward to risk", `${a.plan.rr.toFixed(1)} to 1`] as [string, string]] : []),
      ]
    : [];

  const text = [
    lead,
    "",
    ...(summary ? [summary] : []),
    ...rows.map(([k, v]) => `${k}: ${v}`),
    "",
    `Trading role: ${a.roleName}, holding ${a.roleHolds.charAt(0).toLowerCase()}${a.roleHolds.slice(1)}`,
    `Open the chart and see why: ${a.chartUrl}`,
    "",
    "Technical signal only, from prices that may be delayed. Not investment advice.",
    `Manage alerts: ${a.manageUrl}`,
    `Stop alerts for ${a.symbol}: ${a.unsubscribeUrl}`,
  ].join("\n");

  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f5f6;font:15px/1.5 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#121212">
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;padding:24px">
<p style="margin:0 0 4px;color:#5b6770;font-size:13px">Stockfolio alert · ${esc(a.roleName)}</p>
<h1 style="margin:0 0 12px;font-size:20px">${esc(a.title)}: ${esc(a.symbol)} <span style="font-weight:400;color:#5b6770">${esc(a.name)}</span></h1>
<p style="margin:0 0 12px">${esc(lead)}</p>
${summary ? `<p style="margin:0 0 16px">${esc(summary)}</p>` : ""}
${rows.length ? `<table style="border-collapse:collapse;margin:0 0 16px">${rows.map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:#5b6770">${esc(k)}</td><td style="padding:4px 0"><b>${esc(v)}</b></td></tr>`).join("")}</table>` : ""}
<p style="margin:0 0 20px"><a href="${esc(a.chartUrl)}" style="display:inline-block;background:#121212;color:#fff;text-decoration:none;padding:10px 16px;border-radius:6px">Open the chart and see why</a></p>
<p style="margin:0;color:#5b6770;font-size:12px">Technical signal only, from prices that may be delayed. Not investment advice.<br>
You get this because you turned on alerts for ${esc(a.symbol)} with the ${esc(a.roleName)} role.
<a href="${esc(a.manageUrl)}" style="color:#5b6770">Manage alerts</a> · <a href="${esc(a.unsubscribeUrl)}" style="color:#5b6770">Stop alerts for ${esc(a.symbol)}</a></p>
</div></body></html>`;
  return { subject, html, text };
}

const usd = (v: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(v);

/** The one email about a price the member picked. It asks them to look again; it does not say to sell. */
export function renderPriceAlert(a: { /** members write their own plan, so there are no four questions */ plans?: boolean; symbol: string; picked: number; price: number; chartUrl: string; manageUrl: string; unsubscribeUrl: string }): { subject: string; html: string; text: string } {
  const subject = `${a.symbol} fell to your price of ${usd(a.picked)}`;
  const lead = `This is the price where you wanted to think again. ${a.symbol} is now at ${usd(a.price)}.`;
  const todo = a.plans ? "Is your reason for owning it still true?" : "It is not a reason to sell by itself. Check whether your reasons for owning it still hold, and how much more you could accept losing.";
  const open = a.plans ? "Open the stock and your plan" : "Go through the four questions again";
  const fine = "Prices may be delayed. Not investment advice.", once = "We email you once for each price you pick.";
  const text = [lead, "", todo, "", `${open}: ${a.chartUrl}`, "", `${fine} ${once}`, `Manage alerts: ${a.manageUrl}`, `Delete this price: ${a.unsubscribeUrl}`].join("\n");
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f5f6;font:15px/1.5 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#121212">
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;padding:24px">
<p style="margin:0 0 4px;color:#5b6770;font-size:13px">Stockfolio price alert</p>
<h1 style="margin:0 0 12px;font-size:20px">${esc(subject)}</h1>
<p style="margin:0 0 12px">${esc(lead)}</p>
<p style="margin:0 0 20px">${esc(todo)}</p>
<p style="margin:0 0 20px"><a href="${esc(a.chartUrl)}" style="display:inline-block;background:#121212;color:#fff;text-decoration:none;padding:10px 16px;border-radius:6px">${open}</a></p>
<p style="margin:0;color:#5b6770;font-size:12px">${fine} ${once}<br>
<a href="${esc(a.manageUrl)}" style="color:#5b6770">Manage alerts</a> · <a href="${esc(a.unsubscribeUrl)}" style="color:#5b6770">Delete this price</a></p>
</div></body></html>`;
  return { subject, html, text };
}

/** The reminder that the next part of a "Buy in parts" plan is due. The member decides and places the order. */
export function renderPartReminder(a: { symbol: string; part: number; why: "date" | "drop"; drop: number; price: number | null; amount: string | null; chartUrl: string; manageUrl: string; unsubscribeUrl: string }): { subject: string; html: string; text: string } {
  const subject = `Time for part ${a.part} of 3: ${a.symbol}`;
  const lead = (a.why === "drop" ? `${a.symbol} fell to ${usd(a.drop)}, so your next part comes early.` : "It has been a month since your last part.")
    + (a.price ? ` ${a.symbol} is now at ${usd(a.price)}.` : "");
  const todo = `${a.amount ? `This part is ${a.amount}. ` : ""}Before you buy, check that you still want to own more of it. You can also stop the plan.`;
  const fine = "Prices may be delayed. Not investment advice.", once = "We email you once for each part. You place the order yourself.";
  const text = [lead, "", todo, "", `Open your plan: ${a.chartUrl}`, "", `${fine} ${once}`, `Manage alerts: ${a.manageUrl}`, `Stop this plan: ${a.unsubscribeUrl}`].join("\n");
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f5f6;font:15px/1.5 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#121212">
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;padding:24px">
<p style="margin:0 0 4px;color:#5b6770;font-size:13px">Stockfolio reminder</p>
<h1 style="margin:0 0 12px;font-size:20px">${esc(subject)}</h1>
<p style="margin:0 0 12px">${esc(lead)}</p>
<p style="margin:0 0 20px">${esc(todo)}</p>
<p style="margin:0 0 20px"><a href="${esc(a.chartUrl)}" style="display:inline-block;background:#121212;color:#fff;text-decoration:none;padding:10px 16px;border-radius:6px">Open your plan</a></p>
<p style="margin:0;color:#5b6770;font-size:12px">${fine} ${once}<br>
<a href="${esc(a.manageUrl)}" style="color:#5b6770">Manage alerts</a> · <a href="${esc(a.unsubscribeUrl)}" style="color:#5b6770">Stop this plan</a></p>
</div></body></html>`;
  return { subject, html, text };
}
