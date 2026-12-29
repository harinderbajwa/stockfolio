import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { createAdminClient } from "@/lib/supabase/admin";
import { apply, asked, inCalls, INSTRUCTIONS, SCHEMA, type Headline, type Judged } from "./rules.mjs";

// The AI that says whether a headline is good or bad news for a company (migration 20270104000000_news_ai.sql). It gets
// tickers, company names and public headlines, and nothing else: this file is never told who looks at the page. It has
// no tools, no internet and no database. rules.mjs says what may go in and what may come out.

const MODEL = "claude-haiku-5-5";
/** Calls a day, over everything. A usual day needs a few hundred. */
const CALLS = 800;
/** Headlines of one company in one go, newest first, and how far back the first look goes. */
const MOST = 40, FIRST = 5 * 86_400;

export const hasNewsAi = () => !!process.env.ANTHROPIC_API_KEY;
export type Row = { symbol: string; /** seen without a gap from here */ since: string; until: string; events: Judged[] };
export type Company = { symbol: string; name: string; all: Headline[]; reach: number | null };

const at = (iso: string) => Date.parse(iso) / 1000, iso = (s: number) => new Date(s * 1000).toISOString();

/** What the AI said before, by company. Null before the migration is run. */
export async function judgedOf(symbols: string[]): Promise<Map<string, Row> | null> {
  const db = createAdminClient(), out = new Map<string, Row>();
  for (let i = 0; i < symbols.length; i += 100) {
    const { data, error } = await db.from("news_judged").select("symbol,since,until,events").in("symbol", symbols.slice(i, i + 100));
    if (error) { if (/42P01|PGRST205/.test(error.code)) return null; throw new Error(error.message); }
    for (const r of data as Row[]) out.set(r.symbol, r);
  }
  return out;
}

/** Judges the headlines that came out since the last time. Stops by itself at `until` (milliseconds). */
export async function judgeNews(companies: Company[], until: number): Promise<{ judged: number; calls: number; note: string }> {
  const kept = hasNewsAi() && companies.length ? await judgedOf(companies.map((c) => c.symbol)) : null;
  if (!kept) return { judged: 0, calls: 0, note: hasNewsAi() ? "Run 20270104000000_news_ai.sql to let the AI judge headlines." : "" };
  const db = createAdminClient(), client = new Anthropic({ maxRetries: 2, timeout: 40_000 }), now = Date.now() / 1000;
  const calls = inCalls(companies.flatMap((c) => {
    const row = kept.get(c.symbol), from = row ? at(row.until) : now - FIRST, fresh = c.all.filter((h) => h.at > from && h.at <= now).sort((a, b) => b.at - a.at).slice(0, MOST);
    return fresh.length ? [{ ...c, row, fresh, known: row?.events ?? [] }] : [];
  }));
  let judged = 0, done = 0, note = "";
  const work = async () => {
    for (let call = calls.shift(); call && !note; call = calls.shift()) {
      if (Date.now() > until) { note = "The AI ran out of time. The next run goes on."; return; }
      const { data: free, error } = await db.rpc("news_ai_take", { most: CALLS });
      if (error) throw new Error(error.message);
      if (!free) { note = "The AI reached its limit for today."; return; }
      let raw: unknown;
      try {
        const reply = await client.messages.create({
          model: MODEL, max_tokens: 16_000, system: INSTRUCTIONS,
          output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
          messages: [{ role: "user", content: asked(call) }],
        }, { signal: AbortSignal.timeout(Math.max(1000, until + 20_000 - Date.now())) });
        done++;
        raw = reply.stop_reason === "end_turn" ? JSON.parse(reply.content.findLast((b) => b.type === "text")?.text ?? "") : null;
      } catch (e) {
        // an answer that can't be read is skipped and asked again on the next run; a key that doesn't work stops everything
        const status = e instanceof Anthropic.APIError ? e.status : null;
        console.error("News AI:", status ?? (e instanceof Error ? e.name : "failed"));
        if (status && [401, 402, 403, 429].includes(status)) note = `The AI stopped answering (${status}). The next run goes on.`;
        continue;
      }
      const rows = call.flatMap((c) => {
        const events = apply(raw, c.symbol, c.known, c.fresh, now), oldest = Math.min(...c.fresh.map((h) => h.at));
        // without a gap: the list goes back to where the last look ended, and not more came out than we take
        const whole = c.row && c.fresh.length < MOST && (c.reach ?? now) <= at(c.row.until);
        return events ? [{ symbol: c.symbol, since: whole ? c.row!.since : iso(oldest), until: iso(Math.max(...c.fresh.map((h) => h.at))), events }] : [];
      });
      const { error: unsaved } = rows.length ? await db.from("news_judged").upsert(rows, { onConflict: "symbol" }) : { error: null };
      if (unsaved) throw new Error(unsaved.message);
      judged += rows.length;
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  return { judged, calls: done, note };
}
