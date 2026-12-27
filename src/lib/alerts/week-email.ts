import { esc } from "./email";
import type { Week } from "./week";

// The weekly email in words: subject, HTML and plain text from what week.ts found. The subject shows
// on locked phones, so it has no amounts and no stock names. It says what happened, never what to do.

const MOVERS = 8, LINES = 6;

const usd = (v: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: v >= 1000 ? 0 : 2 }).format(v);
const pct = (v: number) => `${(Math.abs(v) * 100).toFixed(1)}%`;
const flat = (v: number) => Math.abs(v) < 0.0005;
const upDown = (v: number) => (flat(v) ? "flat" : `${v < 0 ? "down" : "up"} ${pct(v)}`);
const day = (d: string, weekday = true) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { ...(weekday && { weekday: "short" }), month: "short", day: "numeric", timeZone: "UTC" });
const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
const names = (a: string[]) => (a.length > 8 ? `${a.slice(0, 8).join(", ")} and ${a.length - 8} more` : a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a.at(-1)}` : a[0]);

type Item = { url?: string; head: string; text: string };
type Part = { title: string; intro?: string; rows?: { s: string; url: string; name: string; move: string; tone: number; note: string }[]; items?: Item[]; after?: string };

export function renderWeek(w: Week, o: { site: string; manageUrl: string; unsubscribeUrl: string }): { subject: string; html: string; text: string } {
  const chart = (s: string) => `${o.site}/charts#${encodeURIComponent(s)}`;
  const reports = w.coming?.length ?? 0, hits = new Set(w.plans.map((h) => h.s)).size;
  const lead = hits ? `Something you asked us to watch happened in ${n(hits, "stock")} this week.` : "Nothing you asked us to watch happened this week.";
  const subject = `Your stocks this week: ${hits ? `${n(hits, "plan")} to look at` : "your summary"}${reports ? `, ${n(reports, "earnings report")} coming` : ""}`;

  const sums: string[] = [];
  if (w.total) sums.push(`Your stocks are worth ${usd(w.total.worth)}. That is ${flat(w.total.part) ? "about the same as a week ago" : `${usd(Math.abs(w.total.change))} ${w.total.change < 0 ? "less" : "more"} than a week ago (${upDown(w.total.part)})`}, with the shares you have now.${w.total.left ? ` ${n(w.total.left, "stock is", "stocks are")} not counted, for lack of a share count or price.` : ""}`);
  sums.push(`The S&P 500 (500 of the largest US companies) was ${upDown(w.market)}.`);

  const parts: Part[] = [];
  if (w.plans.length) parts.push({
    title: "From your plans",
    items: w.plans.slice(0, LINES).map((h): Item => ({ url: chart(h.s), head: h.s, text: h.text })),
    after: ["Is your reason for owning it still true? Open the stock to answer.", w.plans.length > LINES && `${w.plans.length - LINES} more on your portfolio page.`].filter(Boolean).join(" "),
  });

  if (w.back) parts.push({
    title: "Time to look back",
    items: [{ url: `${o.site}/portfolio#decided`, head: `${n(w.back, "decision")} of yours`, text: "Enough time has passed. Did your reason turn out to be true?" }],
  });

  const changed: Item[] = [
    ...(w.reported ?? []).slice(0, LINES).map((r): Item => ({
      url: chart(r.s), head: `${r.s} reported earnings on ${day(r.day)}`,
      text: [
        r.actual != null && r.expected != null && `It earned ${r.actual === r.expected ? "what" : r.actual > r.expected ? "more than" : "less than"} analysts expected.`,
        r.move == null ? "The price has not had a full trading day to react yet." : flat(r.move) ? "The price hardly moved." : `The price ${r.move < 0 ? "fell" : "rose"} ${pct(r.move)} from the day before to the day after.`,
      ].filter(Boolean).join(" "),
    })),
    ...w.turns.slice(0, LINES).map((t): Item => ({ url: chart(t.s), head: `${t.s}: its direction changed`, text: `It went from "${t.from}" to "${t.to}". This is what the price did, not what comes next.` })),
  ];
  parts.push({
    title: "What changed",
    rows: w.movers.slice(0, MOVERS).map((m) => ({ s: m.s, url: chart(m.s), name: m.name, move: flat(m.move) ? "0.0%" : `${m.move < 0 ? "−" : "+"}${pct(m.move)}`, tone: flat(m.move) ? 0 : Math.sign(m.move), note: [m.did, m.big && "bigger move than usual"].filter(Boolean).join(" · ") })),
    items: changed,
    after: [w.movers.length > MOVERS && `These moved the most. Your other ${n(w.movers.length - MOVERS, "stock is", "stocks are")} on your portfolio page.`, w.turns.length > LINES && `${n(w.turns.length - LINES, "more direction")} changed.`, (w.reported?.length ?? 0) > LINES && `${n(w.reported!.length - LINES, "more company", "more companies")} reported earnings.`, !w.reported && "We could not load last week's earnings reports."].filter(Boolean).join(" "),
  });

  const ahead: Item[] = [
    ...(w.coming ?? []).slice(0, LINES).map((r): Item => ({
      url: chart(r.s), head: `${day(r.day)}: ${r.s} reports earnings${r.when === "before" ? " before the market opens" : r.when === "after" ? " after the market closes" : ""}`,
      text: r.usual ? `Its price usually moves about ${Math.max(1, Math.round(r.usual * 100))}% around a report. Nobody can say which way.${r.fall ? ` A fall of that size would change its direction from "${r.fall.from}" to "${r.fall.to}".` : ""}` : "We do not have enough past reports to say how much it usually moves.",
    })),
    ...(w.economy ?? []).map((d): Item => ({ url: `${o.site}/events`, head: `${day(d.day)}: ${names(d.names)}`, text: "" })),
  ];
  const lost = [!w.coming && "earnings dates", !w.economy && "economic reports"].filter(Boolean).join(" or ");
  parts.push({
    title: "Coming up in the next 7 days",
    items: ahead,
    after: [
      !ahead.length && !lost && "None of your companies has a report date we know of, and no major economic report is planned.",
      w.coming && reports > LINES && `${reports - LINES} more reports on the Events page.`,
      w.economy?.length && "Economic reports can move the whole market.",
      lost && `We could not load ${lost} this time. See the Events page.`,
      ahead.length && w.coming && !reports && "None of your companies has a report date we know of in these days.",
    ].filter(Boolean).join(" "),
  });

  const gaps = [
    w.unchecked.length && `We could not check ${names(w.unchecked)} this week.`,
    w.skipped && `${n(w.skipped, "stock is", "stocks are")} not in this email, because it covers up to ${w.owned - w.skipped}.`,
  ].filter(Boolean).join(" ");
  const fine = `Prices are closing prices from ${day(w.from, false)} to ${day(w.to, false)}. Directions are read for ${w.holds} holding, from prices only. This is general information, not advice for you personally.`;
  const portfolio = `${o.site}/portfolio`;

  const text = [
    lead, "", ...sums, "",
    ...parts.flatMap((p) => [
      p.title.toUpperCase(),
      ...(p.rows ?? []).map((r) => `${r.s} ${r.move}${r.note ? ` (${r.note})` : ""}`),
      ...(p.items ?? []).flatMap((i) => [`- ${i.head}`, ...(i.text ? [`  ${i.text}`] : [])]),
      ...(p.after ? [p.after] : []), "",
    ]),
    ...(gaps ? [gaps, ""] : []),
    `Open your portfolio: ${portfolio}`, "", fine, `Change your emails: ${o.manageUrl}`, `Stop this weekly email: ${o.unsubscribeUrl}`,
  ].join("\n");

  const grey = "color:#5b6770", tone = (t: number) => (t > 0 ? "#0b6b47" : t < 0 ? "#b3261e" : "#121212");
  const link = (url: string | undefined, label: string) => (url ? `<a href="${esc(url)}" style="color:#121212">${esc(label)}</a>` : esc(label));
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head><body style="margin:0;padding:24px 12px;background:#f4f5f6;font:15px/1.5 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#121212">
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;padding:24px">
<p style="margin:0 0 4px;${grey};font-size:13px">Stockfolio weekly · ${day(w.from, false)} to ${day(w.to, false)}</p>
<h1 style="margin:0 0 12px;font-size:20px;line-height:1.3">${esc(lead)}</h1>
${sums.map((s) => `<p style="margin:0 0 8px">${esc(s)}</p>`).join("\n")}
${parts.map((p) => `<h2 style="margin:28px 0 8px;padding-top:16px;border-top:1px solid #dfe3e6;font-size:16px">${esc(p.title)}</h2>
${p.rows?.length ? `<table role="presentation" width="100%" style="border-collapse:collapse;margin:0 0 14px">${p.rows.map((r) => `<tr><td style="padding:6px 12px 6px 0;border-bottom:1px solid #eef0f2"><b>${link(r.url, r.s)}</b> <span style="${grey};font-size:13px">${esc(r.name)}</span>${r.note ? `<br><span style="${grey};font-size:13px">${esc(r.note)}</span>` : ""}</td><td align="right" valign="top" style="padding:6px 0;border-bottom:1px solid #eef0f2;white-space:nowrap;color:${tone(r.tone)}"><b>${esc(r.move)}</b></td></tr>`).join("")}</table>` : ""}
${(p.items ?? []).map((i) => `<p style="margin:0 0 12px"><b>${link(i.url, i.head)}</b>${i.text ? `<br>${esc(i.text)}` : ""}</p>`).join("\n")}
${p.after ? `<p style="margin:0 0 12px;${grey};font-size:13px">${esc(p.after)}</p>` : ""}`).join("\n")}
${gaps ? `<p style="margin:16px 0 0;${grey};font-size:13px">${esc(gaps)}</p>` : ""}
<p style="margin:24px 0 20px"><a href="${esc(portfolio)}" style="display:inline-block;background:#121212;color:#fff;text-decoration:none;padding:10px 16px;border-radius:6px">Open your portfolio</a></p>
<p style="margin:0;${grey};font-size:12px">${esc(fine)}<br>
You get this because you turned on the weekly email. <a href="${esc(o.manageUrl)}" style="${grey}">Change your emails</a> · <a href="${esc(o.unsubscribeUrl)}" style="${grey}">Stop this weekly email</a></p>
</div></body></html>`;
  return { subject, html, text };
}
