// Stops the build when the site says what to do. Runs before every `next build` (see package.json).
//
//  1. The buy, hold and sell wording of the earlier version of the site (src/lib/advice) stays gone.
//  2. The charting lessons say what traders do, so only the owner's rules page may use them.
//  3. No page, email or shared research may contain the phrases below.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The lessons and the list of rules, for the owner only, and the files that may use them. */
const LESSONS = ["src/app/admin/rules/lessons", "src/app/admin/rules/catalog"];
const MAY_TEACH = ["src/app/admin/rules/rules-browser.tsx", "src/lib/rule-reviews.ts"];

/** Not checked for wording: the lessons themselves, and what only the owner sees. */
const NOT_CHECKED = ["src/app/admin", "src/lib/rule-reviews.ts"];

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
/** Parts of a sentence about something else, left out before it is checked. */
const ASIDE = /We don’t sell them|[Ww]e never sell it|We do not sell it|do not add up/g;

const files = (p) => (statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => files(join(p, f))) : /\.(js|jsx|mjs|ts|tsx)$/.test(p) ? [p] : []);
const name = (p) => relative(ROOT, p).replaceAll("\\", "/");
const inside = (file, places) => places.some((p) => file === p || file.startsWith(`${p}/`));
const problems = [];

for (const p of files(join(ROOT, "src"))) {
  const file = name(p), src = ts.createSourceFile(p, readFileSync(p, "utf8"), ts.ScriptTarget.Latest, true, /x$/.test(p) ? ts.ScriptKind.TSX : undefined);
  const at = (node) => `${file}:${src.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
  const checked = !inside(file, NOT_CHECKED), specifiers = new Set();
  const visit = (node) => {
    const from = (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) ? node.moduleSpecifier
      : ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText() === "require") ? node.arguments[0] : null;
    if (from && ts.isStringLiteralLike(from)) {
      specifiers.add(from);
      const target = from.text.startsWith("@/") ? join(ROOT, "src", from.text.slice(2)) : from.text.startsWith(".") ? resolve(dirname(p), from.text) : "";
const to = name(target).replace(/\.(js|ts|tsx)$/, "");
      if (LESSONS.includes(to) && !MAY_TEACH.includes(file)) problems.push(`${at(node)} imports the charting lessons (${from.text}), which are for the owner only.`);
    }
    // the parts of a sentence with a value in it are read together, with the value left out
    const text = ts.isTemplateExpression(node) ? [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join("…") : ts.isStringLiteralLike(node) || ts.isJsxText(node) ? node.text : null;
    if (checked && text && !specifiers.has(node) && !FINE.includes(text)) {
      const hit = PHRASES.map((r) => text.replace(ASIDE, "").match(r)?.[0]).find(Boolean);
      if (hit) problems.push(`${at(node)} says "${hit}": ${text.trim().slice(0, 140)}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(src);
}
for (const p of [...MAY_TEACH, ...NOT_CHECKED]) if (!existsSync(join(ROOT, p))) problems.push(`${p} is listed in scripts/check-wording.mjs but does not exist.`);
if (existsSync(join(ROOT, "src/lib/advice"))) problems.push("src/lib/advice is back. No page may say what to do.");

if (problems.length) {
  console.error(`The site must say what happened, not what to do:\n\n${problems.map((x) => `  ${x}`).join("\n")}\n\nSee scripts/check-wording.mjs.`);
  process.exit(1);
}
console.log("Wording check passed: the site says what happened, not what to do.");
