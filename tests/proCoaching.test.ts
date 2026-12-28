// Run: npm test
// Unit tests for src/lib/proCoaching.ts, the deterministic half of Elevaid Pro.
// The "your words" guardrail tests matter most: if one fails, Pro could show
// a student a sentence it wrote for them.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  REDACTION_TEXT,
  adviseGpa,
  compareScores,
  computeEssayOverall,
  computeFitScore,
  countWords,
  deriveScholarshipCriteria,
  dropNeedAdvice,
  enforceNoRewrite,
  findAnchorSpan,
  findStoryOveruse,
  wordLimitStatus,
} from "../src/lib/proCoaching.ts";

const DRAFT =
  "When my grandmother got sick, I started cooking for my family every night. I learned that showing up matters more than having the right words.";

test("countWords handles empty and messy whitespace", () => {
  assert.equal(countWords(""), 0);
  assert.equal(countWords(null), 0);
  assert.equal(countWords("  one\n two\tthree  "), 3);
});

test("findAnchorSpan tolerates case and line-wrap whitespace", () => {
  assert.deepEqual(findAnchorSpan("Led a team of 5", "led a team"), { start: 0, end: 10 });
  assert.ok(findAnchorSpan("cooking for\nmy family", "cooking for my family"));
  assert.equal(findAnchorSpan("abc", "xyz"), null);
  assert.equal(findAnchorSpan("abc", ""), null);
});

test("guardrail keeps short example phrases", () => {
  const r = enforceNoRewrite('Name the dish, like "her red beans and rice".', DRAFT);
  assert.equal(r.redactions, 0);
  assert.match(r.text, /her red beans and rice/);
});

test("guardrail keeps long quotes of the student's own words", () => {
  const note = 'This line, "I learned that showing up matters more than having the right words", is your thesis.';
  const r = enforceNoRewrite(note, DRAFT);
  assert.equal(r.redactions, 0);
});

test("guardrail removes long generated quotes", () => {
  const note =
    'Make it vivid: "Every night after school I stood over the stove, stirring her recipe while she slept upstairs."';
  const r = enforceNoRewrite(note, DRAFT);
  assert.equal(r.redactions, 1);
  assert.ok(r.text.includes(REDACTION_TEXT));
  assert.ok(!r.text.includes("stirring her recipe"));
});

test("guardrail handles curly quotes", () => {
  const note = "Try \u201CEvery night after school I stood over the stove and cooked for all of us.\u201D";
  const r = enforceNoRewrite(note, DRAFT);
  assert.equal(r.redactions, 1);
});

test("guardrail removes unquoted rewrite suggestions", () => {
  const note = "This is vague. Try: I spent every evening of junior year cooking dinner for my four younger siblings.";
  const r = enforceNoRewrite(note, DRAFT);
  assert.equal(r.redactions, 1);
  assert.ok(r.text.startsWith("This is vague."));
  assert.ok(!r.text.includes("four younger siblings"));
});

test("guardrail leaves coaching questions alone", () => {
  const note = "What did you cook first, and what did your grandmother say when she tasted it?";
  const r = enforceNoRewrite(note, DRAFT);
  assert.equal(r.redactions, 0);
  assert.equal(r.text, note);
});

test("wordLimitStatus", () => {
  assert.equal(wordLimitStatus(500, null), "no_limit");
  assert.equal(wordLimitStatus(501, 500), "over");
  assert.equal(wordLimitStatus(500, 500), "within");
  assert.equal(wordLimitStatus(299, 500), "short");
  assert.equal(wordLimitStatus(300, 500), "within");
});

test("essay overall is a fixed formula, capped by length", () => {
  const scores = { answers_prompt: 90, specificity: 90, values_fit: 90, structure: 90 };
  assert.equal(computeEssayOverall(scores, "within"), 90);
  assert.equal(computeEssayOverall(scores, "over"), 70);
  assert.equal(computeEssayOverall(scores, "short"), 75);
  assert.equal(computeEssayOverall({}, "within"), 0);
  assert.equal(computeEssayOverall({ answers_prompt: 100, specificity: 0, values_fit: 0, structure: 0 }, "no_limit"), 35);
});

test("compareScores ignores small model noise", () => {
  const c = compareScores({ a: 60, b: 70, c: 80 }, { a: 72, b: 71, c: 70, d: 50 });
  assert.deepEqual(c.improved, [{ key: "a", from: 60, to: 72 }]);
  assert.deepEqual(c.regressed, [{ key: "c", from: 80, to: 70 }]);
  assert.deepEqual(c.unchanged, ["b"]);
});

test("story overuse flags the same story twice for one provider only", () => {
  const flags = findStoryOveruse([
    { story_id: "s1", essay_id: "e1", provider: "Coca-Cola Scholars" },
    { story_id: "s1", essay_id: "e2", provider: "coca-cola scholars" },
    { story_id: "s1", essay_id: "e3", provider: "Gates" },
    { story_id: "s2", essay_id: "e1", provider: "Coca-Cola Scholars" },
    { story_id: "s3", essay_id: "e4", provider: null },
    { story_id: "s3", essay_id: "e5", provider: null },
  ]);
  assert.equal(flags.length, 1);
  assert.equal(flags[0].story_id, "s1");
  assert.deepEqual(flags[0].essay_ids, ["e1", "e2"]);
});

test("criteria: rules are stated, description is implied", () => {
  const c = deriveScholarshipCriteria({
    name: "Future Leaders Award",
    description: "For students with demonstrated financial need and a record of community service.",
    min_gpa: 3.2,
    fields: ["stem"],
  });
  const by = Object.fromEntries(c.map((x) => [x.key, x.emphasis]));
  assert.deepEqual(by, { field: "stated", service: "implied", leadership: "implied", gpa: "stated", need: "implied" });
});

test("criteria: nothing mentioned", () => {
  const c = deriveScholarshipCriteria({ name: "General Award", description: "Apply online." });
  assert.ok(c.every((x) => x.emphasis === "not_mentioned"));
});

test("GPA advice", () => {
  assert.equal(adviseGpa(null, 3.0).decision, "unknown");
  assert.equal(adviseGpa(2.8, 3.0).decision, "omit");
  assert.equal(adviseGpa(3.1, 3.0).decision, "show");
  assert.equal(adviseGpa(2.6, 2.5).decision, "show");
  assert.equal(adviseGpa(3.4, null).decision, "show");
  assert.equal(adviseGpa(2.7, null).decision, "omit");
  assert.equal(adviseGpa("3.5", "").decision, "show");
});

const cover = (status: "strong" | "weak" | "missing", except: Record<string, "strong" | "weak" | "missing"> = {}) =>
  (["field", "service", "leadership", "gpa", "need"] as const).map((key) => ({ key, status: except[key] ?? status }));

test("fit score only counts what the listing asks for", () => {
  const criteria = deriveScholarshipCriteria({ fields: ["stem"], min_gpa: 3.0 });
  // Everything asked for is strong; service, leadership and need are missing.
  assert.equal(computeFitScore(criteria, cover("missing", { field: "strong", gpa: "strong" })), 100);
  assert.equal(computeFitScore(criteria, cover("strong", { field: "missing", gpa: "missing" })), 0);
  assert.equal(computeFitScore(criteria, []), 0);
});

test("fit score weights requirements over mentions", () => {
  const criteria = deriveScholarshipCriteria({ description: "community service", min_gpa: 3.0 });
  assert.equal(computeFitScore(criteria, cover("strong", { gpa: "missing" })), 40);
  assert.equal(computeFitScore(criteria, cover("strong", { service: "missing" })), 60);
});

test("fit score never charges for need, or for a GPA we said to leave off", () => {
  const need = deriveScholarshipCriteria({ fields: ["stem"], description: "financial need" });
  assert.equal(computeFitScore(need, cover("strong", { need: "missing" })), 100);
  const gpa = deriveScholarshipCriteria({ fields: ["stem"], description: "academic excellence" });
  assert.equal(computeFitScore(gpa, cover("strong", { gpa: "missing" }), "omit"), 100);
  assert.ok(computeFitScore(gpa, cover("strong", { gpa: "missing" }), "show")! < 100);
});

test("no fit score when the listing gives nothing to score on", () => {
  assert.equal(computeFitScore(deriveScholarshipCriteria({ description: "Apply today." }), cover("strong")), null);
  assert.equal(computeFitScore(deriveScholarshipCriteria({ description: "financial need" }), cover("strong")), null);
});

// --- Hardened guardrail: widened triggers, colon payloads, student voice ---

test("guardrail removes 'here is a stronger opening' rewrites", () => {
  const r = enforceNoRewrite(
    "Here is a stronger opening: I grew up watching my grandmother count every dollar at the kitchen table.",
    DRAFT,
  );
  assert.ok(r.redactions >= 1);
  assert.ok(!r.text.includes("count every dollar"));
});

test("guardrail removes 'could read' rewrites", () => {
  const r = enforceNoRewrite(
    "Your first line could read: When the lab lights flickered, I knew the experiment had failed.",
    DRAFT,
  );
  assert.ok(r.redactions >= 1);
  assert.ok(!r.text.includes("lab lights flickered"));
});

test("guardrail removes bare first-person rewrite sentences", () => {
  const r = enforceNoRewrite(
    "I learned resilience the summer my family's store closed and we rebuilt it together.",
    DRAFT,
  );
  assert.equal(r.redactions, 1);
  assert.ok(!r.text.includes("resilience"));
});

test("guardrail removes blockquoted and fenced rewrites", () => {
  const bq = enforceNoRewrite(
    "Something like this:\n> Every night after school I stood over the stove and cooked for all of us.",
    DRAFT,
  );
  assert.ok(bq.redactions >= 1);
  assert.ok(!bq.text.includes("stood over the stove"));
  const fenced = enforceNoRewrite(
    "```\nEvery night after school I stood over the stove and cooked for all of us.\n```",
    DRAFT,
  );
  assert.ok(fenced.redactions >= 1);
  assert.ok(!fenced.text.includes("stood over the stove"));
});

test("guardrail removes the follow-on sentence of a multi-sentence rewrite", () => {
  const r = enforceNoRewrite(
    "Try: I spent every evening of junior year cooking dinner for my siblings. I kept cooking while they finished their homework at the table.",
    DRAFT,
  );
  assert.equal(r.redactions, 2);
  assert.ok(!r.text.includes("homework at the table"));
});

test("guardrail removes 'for example, write' payloads", () => {
  const r = enforceNoRewrite(
    "For example, write about the night you stayed late to finish the prototype for your team.",
    DRAFT,
  );
  assert.ok(r.redactions >= 1);
  assert.ok(!r.text.includes("prototype"));
});

test("guardrail keeps quoted anchors and second-person coaching", () => {
  const anchor = enforceNoRewrite(
    '"I learned that showing up matters more than having the right words." That is your thesis.',
    DRAFT,
  );
  assert.equal(anchor.redactions, 0);
  const coaching = enforceNoRewrite(
    "Your second paragraph buries the strongest detail; consider moving it earlier because readers decide fast.",
    DRAFT,
  );
  assert.equal(coaching.redactions, 0);
  const question = enforceNoRewrite(
    "What did you learn the summer your family's store closed?",
    DRAFT,
  );
  assert.equal(question.redactions, 0);
});

test("guardrail keeps short example phrases and rubric language", () => {
  const short = enforceNoRewrite('Try: "counting every dollar" as your image.', DRAFT);
  assert.equal(short.redactions, 0);
  const rubric = enforceNoRewrite(
    "Specificity: the draft names concrete details instead of general claims about hard work.",
    DRAFT,
  );
  assert.equal(rubric.redactions, 0);
});

test("resume feedback never faults a resume for financial need", () => {
  assert.equal(
    dropNeedAdvice("Your 3.6 GPA and lab work fit well. It lacks any indication of financial need. Adding a need statement will help."),
    "Your 3.6 GPA and lab work fit well.",
  );
  const kept = "You need clearer results in your lab bullets. Your field matches.";
  assert.equal(dropNeedAdvice(kept), kept);
  assert.equal(dropNeedAdvice(""), "");
});
