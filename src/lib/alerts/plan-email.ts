import { ANSWERS } from "@/lib/plans";
import { esc } from "./email";

// The email when something happens that a member asked us to watch in their own plan. It repeats their own
// words and asks whether their reason still holds. The price and the next step are theirs, never ours.

export function renderPlanMail(a: { symbol: string; happened: string[]; /** they asked for all of it at once */ together?: boolean; why: string; thenDo: string; /** the day they wrote the reason */ wrote: string; /** what prices did since then */ since: string; site: string; unsubscribeUrl: string }): { subject: string; html: string; text: string } {
  const page = (answer?: string) => `${a.site}/charts${answer ? `?answer=${answer}` : ""}#${encodeURIComponent(a.symbol)}`;
  const subject = a.together ? `${a.symbol}: everything you asked us to watch is now true` : `${a.symbol}: something you asked us to watch happened`, lead = a.together ? `${a.happened.length === 2 ? "Both" : `All ${a.happened.length}`} are true at once` : "You asked us to tell you about this";
  const why = a.why.trim(), then = a.thenDo.trim(), manage = `${a.site}/portfolio`;
  const fine = "You get this because you set it in your plan. General information, not advice for you personally. Prices may be delayed.";
  const text = [
    `${lead}:`, ...a.happened.map((h) => `- ${h}`), "",
    ...(why || then ? [`What you wrote on ${a.wrote}`, ...(why ? [`I want to own it because: ${why}`] : []), ...(then ? [`When something happens, I will: ${then}`] : []), ""] : []),
    ...(a.since ? ["Since you wrote that", a.since, ""] : []),
    ...(why ? ["Is your reason still true?", ...Object.entries(ANSWERS).map(([k, name]) => `${name}: ${page(k)}`)] : [`Open your plan: ${page()}`]), "",
    fine, `Your plans: ${manage}`, `Stop emails about ${a.symbol}: ${a.unsubscribeUrl}`,
  ].join("\n");
  const button = (href: string, label: string) => `<a href="${esc(href)}" style="display:inline-block;margin:0 8px 8px 0;background:#0c1f1a;color:#fff;text-decoration:none;font-weight:600;padding:11px 20px">${esc(label)}</a>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head><body style="margin:0;padding:24px 12px;background:#dcefe7;font:16px/1.5 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0c1f1a">
<div style="max-width:560px;margin:0 auto;background:#fff;padding:26px 24px">
<p style="margin:0 0 4px;color:#38564c;font-size:14px">Your plan for ${esc(a.symbol)}</p>
<h1 style="margin:0 0 12px;font-size:21px;line-height:1.3">${lead}</h1>
${a.happened.map((h) => `<p style="margin:0 0 12px">${esc(h)}</p>`).join("\n")}
${why || then ? `<div style="margin:18px 0;padding:18px;background:#0c1f1a;color:#dcefe7"><p style="margin:0 0 8px;font-size:14px;color:#a9cbbd">What you wrote on ${esc(a.wrote)}</p>${why ? `<p style="margin:0 0 10px"><b>I want to own it because</b><br>${esc(why)}</p>` : ""}${then ? `<p style="margin:0"><b>When something happens, I will</b><br>${esc(then)}</p>` : ""}</div>` : ""}
${a.since ? `<p style="margin:0 0 18px"><b>Since you wrote that</b><br>${esc(a.since)}</p>` : ""}
${why ? `<p style="margin:0 0 8px"><b>Is your reason still true?</b></p><p style="margin:0 0 12px">${Object.entries(ANSWERS).map(([k, name]) => button(page(k), name)).join("")}</p>` : `<p style="margin:0 0 12px">${button(page(), "Open your plan")}</p>`}
<p style="margin:16px 0 0;color:#38564c;font-size:13px">${fine}<br><a href="${esc(manage)}" style="color:#38564c">Your plans</a> · <a href="${esc(a.unsubscribeUrl)}" style="color:#38564c">Stop emails about ${esc(a.symbol)}</a></p>
</div></body></html>`;
  return { subject, html, text };
}
