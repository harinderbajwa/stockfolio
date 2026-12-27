import "server-only";
import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { getFundFile } from "@/lib/fund-file";
import { createAdminClient } from "@/lib/supabase/admin";
import { AI_VERSION, aiAnswer, CHECK_INSTRUCTIONS, checkAnswer, factsOf, fixedAnswer, gate, INSTRUCTIONS, passed, sameQuestion, SCHEMA, VERDICT, type Answer, type Fact, type Saved } from "./rules.mjs";

// The Research AI. It explains the newest saved research record of one stock. It gets the question and that record, and
// nothing else: this file is never told who asks, and imports nothing that reads a member's stocks, plans or account.
// The AI has no tools, no internet and no database. rules.mjs says what may go in and what may come out.

const WRITER = "claude-opus-5-6", CHECKER = "claude-haiku-5-5";

/** Without a key there is no Research AI, whatever the switch in Admin says. */
export const hasKey = () => !!process.env.ANTHROPIC_API_KEY;

export type Reply = { answer: Answer; no: number; made_on: string } | { failed: "no-record" | "limit" | "ai" };

/** @param take counts one use of the AI, and says no when the day's limit is reached. Saved and fixed answers are free. */
export async function askResearch(symbol: string, question: string, take: () => Promise<boolean>): Promise<Reply> {
  const db = createAdminClient();
  const [{ names }, { data, error }] = await Promise.all([getFundFile(), db.from("research_records").select("no,made_on,content").eq("symbol", symbol).order("no", { ascending: false }).limit(2)]);
  if (error) throw new Error(`records: ${error.message}`);
  const [record, before = null] = (data ?? []) as Saved[];
  if (!record) return { failed: "no-record" };
  const { name } = record.content, about = { name, symbol }, facts = factsOf(record, before), of = { no: record.no, made_on: record.made_on };

  const g = gate(question, symbol, names);
  if (g.kind !== "ask") return { answer: fixedAnswer(g.kind, facts, { name, stock: g.stock }), ...of };

  // The first answer to a question is saved and given to everyone who asks the same about the same record.
  // The question itself is not saved, only a fingerprint of it.
  const key = { symbol, no: record.no, version: AI_VERSION, question: createHash("sha256").update(sameQuestion(question)).digest("hex") };
  const saved = async () => {
    const { data: row, error: failed } = await db.from("research_answers").select("answer").match(key).maybeSingle();
    if (failed) throw new Error(`answers: ${failed.message}`);
    return (row?.answer as Answer | undefined) ?? null;
  };
  const old = await saved();
  if (old) return { answer: old, ...of };
  if (!(await take())) return { failed: "limit" };

  const written = await write(question, facts, about);
  if (!written) return { failed: "ai" };
  const answer = written === "not-in-record" ? fixedAnswer(written, facts, about) : written;
  const { error: unsaved } = await db.from("research_answers").upsert({ ...key, answer }, { onConflict: "symbol,no,version,question", ignoreDuplicates: true });
  if (unsaved) throw new Error(`answers: ${unsaved.message}`);
  // when two people asked at the same moment, both get the one that was saved first
  return { answer: (await saved()) ?? answer, ...of };
}

/** Two tries. What fails a check is thrown away and never shown. */
async function write(question: string, facts: Fact[], about: { name: string; symbol: string }): Promise<Answer | "not-in-record" | null> {
  const client = new Anthropic({ maxRetries: 1, timeout: 25_000 }), signal = AbortSignal.timeout(52_000);
  const record = `The record is about ${about.name} (${about.symbol}).\n\nFacts:\n${facts.map((f) => JSON.stringify(f)).join("\n")}`;
  for (let n = 1, why = ""; n <= 2; n++) {
    try {
      const reply = await client.beta.messages.create({
        model: WRITER, max_tokens: 8000,
        // when a safety filter declines by mistake, another Claude model answers under the same checks
        betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
        system: [{ type: "text", text: INSTRUCTIONS }, { type: "text", text: record, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: `${JSON.stringify({ question })}${why && `\n\nAn earlier draft broke a rule (${why}). Follow every rule this time.`}` }],
      }, { signal });
      if (reply.stop_reason === "refusal") return null;
      const got = reply.stop_reason === "end_turn" ? checkAnswer(parse(reply.content), facts, about) : { ok: false as const, why: reply.stop_reason ?? "stopped" };
      if (got.ok && !got.covered) return "not-in-record";
      if (got.ok && (await stands(client, got.sentences, signal))) return aiAnswer(got.sentences);
      why = got.ok ? "a sentence that its facts do not support" : got.why;
    } catch (e) {
      // a busy or unreachable service was already tried again by the client
      if (e instanceof Anthropic.APIError || signal.aborted) { console.error("Research AI:", e instanceof Anthropic.APIError ? `${e.status ?? "no answer"} ${e.type ?? ""}` : "too slow"); return null; }
      throw e;
    }
    console.warn(`Research AI: draft ${n} for ${about.symbol} not shown (${why})`); // never the question
  }
  return null;
}

/** A second, smaller model compares each sentence with the facts it names. It does not see the question. */
async function stands(client: Anthropic, sentences: { text: string; facts: Fact[] }[], signal: AbortSignal): Promise<boolean> {
  const reply = await client.beta.messages.create({
    model: CHECKER, max_tokens: 4000,
    output_config: { effort: "low", format: { type: "json_schema", schema: VERDICT } },
    system: CHECK_INSTRUCTIONS,
    messages: [{ role: "user", content: JSON.stringify(sentences.map((s, i) => ({ n: i + 1, sentence: s.text, facts: s.facts.map(({ label, value, more }) => ({ label, value, more })) }))) }],
  }, { signal });
  return reply.stop_reason === "end_turn" && passed(parse(reply.content), sentences.length);
}

function parse(content: { type: string }[]): unknown {
  const last = content.findLast((b): b is { type: "text"; text: string } => b.type === "text");
  try { return JSON.parse(last?.text ?? ""); } catch { return null; }
}
