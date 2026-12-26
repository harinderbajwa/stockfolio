// Stops the build when shared research says what to do. Runs before every `next build` (see package.json).
//
//  1. Everything that tells people what they could do lives in src/lib/advice. Only the files below may
//     import it, and each of them uses it for the version with signals alone.
//  2. The wording in shared research, and in the version where members write their own plans, must not
//     contain the phrases below. Wording for the version with signals belongs in src/lib/advice.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), ADVICE = join(ROOT, "src/lib/advice");

/** Before adding a file, make sure it asks for the `member_plans` switch first, or is for the owner only. */
const MAY_ADVISE = [
  "src/app/page.tsx",
  "src/app/admin/rules/rules-browser.tsx",
  "src/app/api/events/effect/route.ts",
  "src/app/api/portfolio/signals/route.ts",
  "src/components/charts/chart-engine.js",
  "src/components/charts/decide.js",
  "src/components/portfolio/answer.tsx",
  "src/components/portfolio/portfolio.tsx",
  "src/lib/alerts/run.ts",
  "src/lib/alerts/week-email.ts",
  "src/lib/alerts/week.ts",
  "src/lib/record.ts",
  "src/lib/rule-reviews.ts",
];

/** Files and folders whose wording says what happened, never what to do. */
const FACTS_ONLY = ["src/lib/chart-rules", "src/lib/market.ts", "src/lib/plans.ts", "src/lib/look-back.ts", "src/lib/known.ts", "src/lib/replay.ts", "src/lib/moments.ts", "src/lib/since.ts", "src/lib/briefing.ts", "src/lib/rebuild.ts", "src/lib/patterns.ts", "src/lib/shared-reasons.ts", "src/lib/odds.ts", "src/lib/conflict-results.ts", "src/lib/similar.ts", "src/app/scorecard/evidence", "src/lib/alerts/watch.ts", "src/lib/alerts/plan-email.ts", "src/lib/alerts/change-email.ts", "src/lib/alerts/changes.ts", "src/components/plans", "src/components/portfolio/plans.tsx", "src/components/portfolio/decisions.tsx", "src/components/portfolio/shared.tsx", "src/components/portfolio/known.tsx", "src/components/portfolio/older.tsx", "src/components/portfolio/moments.tsx", "src/components/portfolio/since.tsx", "src/components/portfolio/together.tsx", "src/lib/inside.ts", "src/components/portfolio/inside.tsx", "src/components/portfolio/ask.tsx", "src/lib/assistant", "src/app/api/portfolio/ask"];

const PHRASES = [
  /\b(buy|sell) (signals?|now|more|again|it|them|some|a part|at|near|around|below|above|the|only|if|when|everything)\b/i,
  /\b(do not|don['’]t|never|no need to|time to|reasons? to|you (could|can|should|might want to)|better to|consider|wait (to|and|until|before)) (buy|buying|sell|selling|add|adding|hold|trade|act|chase)\b/i,
  /\b(hold or add|hold, (do not|or) add|take (some )?profits?|taking (some )?profits?|stay out|stand aside|skip (it|this)|not one to chase|avoid (it|this|for now)|size down|ramp up|good (time|price|location) (to|for)|wait (for|until) (a|the|it|price)|new money|get out|you should|should you|keep what you have|nothing (else )?to do)\b/i,
];
/** Exact wording that contains a phrase without advising anybody. */
const FINE = [
  "Nothing to do today", // no plan asks for an answer
  "Buy more", "Sell some", "Buy it", "Don’t buy", // what a member can say they decided (DECISIONS in src/lib/plans.ts)
];

const files = (p) => (statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => files(join(p, f))) : /\.(js|jsx|mjs|ts|tsx)$/.test(p) ? [p] : []);
const name = (p) => relative(ROOT, p).replaceAll("\\", "/");
const inside = (file, places) => places.some((p) => file === p || file.startsWith(`${p}/`));
const problems = [];

for (const p of files(join(ROOT, "src"))) {
  const file = name(p), src = ts.createSourceFile(p, readFileSync(p, "utf8"), ts.ScriptTarget.Latest, true, /x$/.test(p) ? ts.ScriptKind.TSX : undefined);
  const at = (node) => `${file}:${src.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
  const facts = inside(file, FACTS_ONLY), advice = inside(file, ["src/lib/advice"]), specifiers = new Set();
  const visit = (node) => {
    const from = (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) ? node.moduleSpecifier
      : ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText() === "require") ? node.arguments[0] : null;
    if (from && ts.isStringLiteralLike(from)) {
      specifiers.add(from);
      const target = from.text.startsWith("@/") ? join(ROOT, "src", from.text.slice(2)) : from.text.startsWith(".") ? resolve(dirname(p), from.text) : "";
      if (!advice && (target === ADVICE || target.startsWith(join(ADVICE, "/"))) && !MAY_ADVISE.includes(file)) problems.push(`${at(node)} imports advice (${from.text}). Use src/lib/chart-rules instead.`);
    }
    // the parts of a sentence with a value in it are read together, with the value left out
    const text = ts.isTemplateExpression(node) ? [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join("…") : ts.isStringLiteralLike(node) || ts.isJsxText(node) ? node.text : null;
    if (facts && text && !specifiers.has(node) && !FINE.includes(text)) {
      const hit = PHRASES.map((r) => text.match(r)?.[0]).find(Boolean);
      if (hit) problems.push(`${at(node)} says "${hit}": ${text.trim().slice(0, 140)}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(src);
}
for (const p of [...MAY_ADVISE, ...FACTS_ONLY]) if (!existsSync(join(ROOT, p))) problems.push(`${p} is listed in scripts/check-wording.mjs but does not exist.`);

if (problems.length) {
  console.error(`Shared research must say what happened, not what to do:\n\n${problems.map((x) => `  ${x}`).join("\n")}\n\nWording for the version with signals belongs in src/lib/advice. See scripts/check-wording.mjs.`);
  process.exit(1);
}
console.log("Wording check passed: shared research says what happened, not what to do.");
