import { esc } from "@/lib/alerts/email";
import { claimOf } from "./claims.mjs";

// The words of the two emails for visitors without an account. Everyone gets the same: no share prices, no company
// names, and nothing about the reader.

export type VisitorWeek = {
  /** the Sunday it belongs to */ sunday: string;
  /** the big US economic reports still to come this week. Null when we could not look them up. */ due: { day: string; names: string[] }[] | null;
  /** our price ranges that ended in the week before. Null when none did, or they could not be read. */ ranges: { held: number; all: number } | null;
};
type Links = { site: string; /** the postal address of the sender, which the law asks for */ address: string; stopUrl: string; /** whether anyone can open an account now */ signups: boolean };

const weekday = (d: string) => new Date(d).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
const list = (a: string[]) => (a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a.at(-1)}` : a[0]);
const host = (site: string) => site.replace(/^https?:\/\//, "");
const FONT = "font:16px/1.5 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0c1f1a";
const page = (title: string, inside: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head><body style="margin:0;padding:24px 12px;background:#dcefe7;${FONT}">
<div style="max-width:560px;margin:0 auto;background:#ffffff;padding:28px 24px">
${inside}
</div></body></html>`;
const button = (url: string, label: string) => `<a href="${esc(url)}" style="display:inline-block;background:#0c1f1a;color:#ffffff;text-decoration:none;padding:13px 22px;font-weight:600">${esc(label)}</a>`;

/** The first email: nothing else is sent until the link in it is used. */
export function renderConfirm(a: { site: string; confirmUrl: string }) {
  const subject = "Confirm your Sunday email from Stockfolio";
  const lead = "One more click, and one minute about stocks comes to you every Sunday.", no = "Didn’t ask for this? Then do nothing. We delete your address within two weeks.";
  return {
    subject,
    text: [lead, "", `Yes, send it to me: ${a.confirmUrl}`, "", no, host(a.site)].join("\n"),
    html: page(subject, `<p style="margin:0 0 22px;font-size:20px;line-height:1.35">${esc(lead)}</p>
<p style="margin:0 0 24px">${button(a.confirmUrl, "Yes, send it to me")}</p>
<p style="margin:0;color:#4a635a;font-size:13px">${esc(no)}<br>Stockfolio, ${esc(host(a.site))}</p>`),
  };
}

/** The Sunday email. */
export function renderVisitorWeek(w: VisitorWeek, o: Links) {
  const c = claimOf(w.sunday), subject = `“${c.say}”`;
  const go = o.signups ? { url: `${o.site}/signup`, label: "Check a tip you heard", note: "With a free account." } : { url: `${o.site}/#tests`, label: "See all our tests", note: "" };
  const week = !w.due ? "" : w.due.length ? `${w.due.map((d) => `${weekday(d.day)}: ${list(d.names)}.`).join(" ")} Reports like these can move the whole market.` : "None of the best-known US economic reports is due.";
  const right = w.ranges ? `Of the price ranges that ended last week, ${Math.round((100 * w.ranges.held) / w.ranges.all)} in 100 held. ${(w.ranges.all - w.ranges.held).toLocaleString("en-US")} of ${w.ranges.all.toLocaleString("en-US")} missed.` : "";
  const fine = `Everyone gets the same email. General information, not advice. We counted ${c.counted.charAt(0).toLowerCase() === "m" ? "m" + c.counted.slice(1) : c.counted}, all companies that still trade today. Past prices do not tell you what comes next.`;
  const why = `You asked for this at ${host(o.site)}.`, stop = "Stop these emails and delete my address";

  const text = [
    subject, "", `${c.big} ${c.than}`, c.text, "", `${go.label}: ${go.url}`, "",
    ...(week ? ["THIS WEEK", week, ""] : []), ...(right ? ["WERE WE RIGHT?", right, `See them all: ${o.site}/scorecard`, ""] : []),
    fine, why, `${stop}: ${o.stopUrl}`, o.address,
  ].join("\n");
  const h2 = "margin:26px 0 4px;padding-top:18px;border-top:1px solid #c5dbd1;font-size:16px";
  const html = page(subject, `<p style="margin:0 0 14px;color:#4a635a;font-size:13px">Stockfolio, one minute every Sunday</p>
<h1 style="margin:0 0 18px;font-size:22px;line-height:1.3;font-weight:600">${esc(subject)}</h1>
<p style="margin:0 0 4px;font-size:32px;line-height:1.15;font-weight:700;color:#14503f">${esc(c.big)}</p>
<p style="margin:0 0 14px">${esc(c.than)}</p>
<p style="margin:0 0 22px">${esc(c.text)}</p>
<p style="margin:0">${button(go.url, go.label)}${go.note ? `<br><span style="color:#4a635a;font-size:13px">${esc(go.note)}</span>` : ""}</p>
${week ? `<h2 style="${h2}">This week</h2><p style="margin:0">${esc(week)}</p>` : ""}
${right ? `<h2 style="${h2}">Were we right?</h2><p style="margin:0">${esc(right)} <a href="${esc(o.site)}/scorecard" style="color:#0c1f1a">See them all</a></p>` : ""}
<p style="margin:26px 0 0;padding-top:18px;border-top:1px solid #c5dbd1;color:#4a635a;font-size:12px">${esc(fine)}<br>${esc(why)} <a href="${esc(o.stopUrl)}" style="color:#4a635a">${esc(stop)}</a><br>${esc(o.address)}</p>`);
  return { subject, text, html };
}
