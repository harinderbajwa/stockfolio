import { SHOWN, went, type Briefing, type Stock } from "@/lib/since";
import { esc } from "./email";

// The morning email when something important changed: the same list as "What changed" on the Portfolio page, short
// enough to read in a minute. It says what happened and repeats the member's own reason, never what to do.

const day = (d: string) => new Date(d.length === 10 ? `${d}T12:00:00Z` : d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: d.length === 10 ? "UTC" : "America/New_York" });
const short = (s: string) => (s.length > 120 ? `${s.slice(0, 117).trimEnd()}…` : s);
const many = (n: number) => `${n} stock${n === 1 ? "" : "s"}`;

/** Whether there is anything they do not know yet. What a plan email already told them does not count. */
export const hasNews = (b: Briefing) => b.changed.some((x) => x.changes.some((c) => !c.mailed));

/** The subject has no names or amounts, because it can show on a locked phone. */
export function renderChanges(b: Briefing, at: { site: string; manageUrl: string; unsubscribeUrl: string }): { subject: string; html: string; text: string } {
  const total = b.changed.length + b.along.length + b.same.length, open = b.changed.slice(0, SHOWN), rest = b.changed.slice(SHOWN), page = `${at.site}/portfolio#since`;
  const subject = `${b.changed.length} of your ${many(total)} changed`, lead = `Since ${day(b.since)}: ${b.changed.length} of ${many(total)} changed`;
  const market = b.market === null ? "" : `S&P 500: ${went(b.market)}${b.wild ? ", an unusually big move" : ""}.`;
  const names = (list: Stock[]) => list.map((x) => `${x.s}${x.move === null ? "" : ` ${went(x.move)}`}`).join(", ");
  const quiet = b.same.length ? `Nothing important changed in the other ${b.same.length === 1 ? "one" : b.same.length}.` : "";
  const extra: [string, string][] = [
    ...(rest.length ? [["Also changed", names(rest)] as [string, string]] : []), ...(b.along.length ? [["Moved with the whole market", names(b.along)] as [string, string]] : []),
    ...(b.coming.length ? [["Reports in the next 7 days", b.coming.map((c) => `${c.s} ${day(c.day)}`).join(", ")] as [string, string]] : []),
    ...(b.gaps.length ? [["Could not check", b.gaps.map((g) => `${g.what} of ${g.stocks.join(", ")}`).join("; ")] as [string, string]] : []),
    ...(b.noFilings.length ? [["Without SEC filings", b.noFilings.join(", ")] as [string, string]] : []),
  ];
  const fine = "You get this only when something important changed. General information, not advice for you personally. Prices may be delayed.";
  const text = [
    lead, market, "",
    ...open.flatMap((x) => [x.s, ...x.changes.map((c) => `- ${c.text}${c.more ? ` ${c.more}` : ""}${c.source ? ` ${c.source.name}: ${c.source.url}` : ""}`), ...(x.why ? [`Your reason: ${short(x.why)}`] : []), ""]),
    ...(quiet ? [quiet, ""] : []), ...extra.map(([k, v]) => `${k}: ${v}`), ...(extra.length ? [""] : []),
    `See everything we checked: ${page}`, "", fine, `Change this email: ${at.manageUrl}`, `Stop this email: ${at.unsubscribeUrl}`,
  ].join("\n");
  const link = (href: string, label: string, style = "color:#0c1f1a") => `<a href="${esc(href)}" style="${style}">${esc(label)}</a>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head><body style="margin:0;padding:24px 12px;background:#dcefe7;font:16px/1.5 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0c1f1a">
<div style="max-width:560px;margin:0 auto;background:#fff;padding:26px 24px">
<h1 style="margin:0 0 4px;font-size:21px;line-height:1.3">${esc(lead)}</h1>
${market ? `<p style="margin:0 0 14px;color:#38564c;font-size:14px">${esc(market)}</p>` : ""}
${open.map((x) => `<div style="padding:14px 0;border-top:1px solid #c5ddd2"><p style="margin:0 0 4px;font-size:18px">${link(`${at.site}/charts#${encodeURIComponent(x.s)}`, x.s, "color:#0c1f1a;font-weight:700")}</p>
${x.changes.map((c) => `<p style="margin:0 0 6px"><b>${esc(c.text)}</b>${c.source ? ` <span style="font-size:14px">${link(c.source.url, c.source.name)}</span>` : ""}${c.more ? `<br><span style="color:#38564c;font-size:14px">${esc(c.more)}</span>` : ""}</p>`).join("\n")}
${x.why ? `<p style="margin:0;font-size:15px"><span style="color:#38564c">Your reason:</span> ${esc(short(x.why))}</p>` : ""}</div>`).join("\n")}
${quiet ? `<p style="margin:0;padding:14px 0 10px;border-top:1px solid #c5ddd2"><b>${quiet}</b></p>` : ""}
${extra.map(([k, v]) => `<p style="margin:0 0 6px;font-size:14px"><b>${esc(k)}:</b> ${esc(v)}</p>`).join("\n")}
<p style="margin:18px 0 0">${link(page, "See everything we checked", "display:inline-block;background:#0c1f1a;color:#fff;text-decoration:none;font-weight:600;padding:11px 20px")}</p>
<p style="margin:20px 0 0;color:#38564c;font-size:13px">${fine}<br>${link(at.manageUrl, "Change this email", "color:#38564c")} · ${link(at.unsubscribeUrl, "Stop this email", "color:#38564c")}</p>
</div></body></html>`;
  return { subject, html, text };
}
