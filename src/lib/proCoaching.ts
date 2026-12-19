// Elevaid Pro coaching logic: the deterministic half of resume strengthening
// and essay critique. The model judges; this file decides anything that can
// be checked by code, so the result can't be talked into a wrong answer.
//
// This file is copied byte-for-byte to supabase/functions/_shared/proCoaching.ts
// (CI runs cmp on the pair). Keep it dependency-free and runnable by both
// Node's --experimental-strip-types and Deno: no enums, no imports.

export const PRO_RUBRIC_VERSION = "pro-1.0";

// ---------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------

export function countWords(text: string | null | undefined): number {
  if (!text) return 0;
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** Exact, then case-insensitive, then whitespace-tolerant. Same rule as resume-review. */
export function findAnchorSpan(text: string, anchor: string): { start: number; end: number } | null {
  if (!anchor) return null;
  let start = text.indexOf(anchor);
  if (start !== -1) return { start, end: start + anchor.length };

  start = text.toLowerCase().indexOf(anchor.toLowerCase());
  if (start !== -1) return { start, end: start + anchor.length };

  const escaped = anchor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  try {
    const m = new RegExp(escaped, "i").exec(text);
    if (m) return { start: m.index, end: m.index + m[0].length };
  } catch {
    // escaped above, so unreachable in practice
  }
  return null;
}

function normalizeForMatch(text: string): string {
  return text.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------------------
// "Your words" guardrail
// ---------------------------------------------------------------------------
// Pro critiques, it never rewrites. The model is told so, but this is the
// enforcement: any quoted text in a note that is NOT the student's own words
// and is longer than a short example phrase gets removed before it is stored
// or shown. Same for "Try: ..." / "Rewrite it as ..." style suggestions.

export const EXAMPLE_PHRASE_MAX_WORDS = 8;
export const REDACTION_TEXT = "[example removed: say this in your own words]";

export interface GuardrailResult {
  text: string;
  redactions: number;
}

const QUOTE_PATTERN = /"([^"]+)"|\u201C([^\u201D]+)\u201D/g;
const SUGGESTION_PATTERN =
  /\b(?:try(?: writing| saying)?|instead,? (?:write|say)|rewrite (?:it|this) as|you could (?:write|say)|consider (?:writing|saying)|change (?:it|this) to|replace (?:it|this) with)\s*:?\s+(.+)$/i;

export function enforceNoRewrite(text: string, studentDraft: string, maxWords: number = EXAMPLE_PHRASE_MAX_WORDS): GuardrailResult {
  if (!text) return { text: "", redactions: 0 };
  const draftNorm = normalizeForMatch(studentDraft || "");
  let redactions = 0;

  const isStudentWords = (fragment: string) => {
    const n = normalizeForMatch(fragment);
    return n.length > 0 && draftNorm.includes(n);
  };

  let out = text.replace(QUOTE_PATTERN, (whole, a: string | undefined, b: string | undefined) => {
    const inner = (a ?? b ?? "").trim();
    if (countWords(inner) <= maxWords || isStudentWords(inner)) return whole;
    redactions++;
    return REDACTION_TEXT;
  });

  // Unquoted suggestions: "Try: I learned that ...". Check each sentence.
  const sentences = out.split(/(?<=[.!?])\s+/);
  out = sentences
    .map((sentence) => {
      const m = SUGGESTION_PATTERN.exec(sentence);
      if (!m) return sentence;
      const suggestion = m[1].replace(/[.!?]+$/, "").trim();
      if (suggestion.includes(REDACTION_TEXT)) return sentence;
      if (countWords(suggestion) <= maxWords || isStudentWords(suggestion)) return sentence;
      redactions++;
      return sentence.slice(0, m.index).trimEnd() + (m.index > 0 ? " " : "") + REDACTION_TEXT;
    })
    .join(" ");

  return { text: out, redactions };
}

// ---------------------------------------------------------------------------
// Essay scoring
// ---------------------------------------------------------------------------

export const ESSAY_CATEGORIES = ["answers_prompt", "specificity", "values_fit", "structure"] as const;
export type EssayCategory = (typeof ESSAY_CATEGORIES)[number];

export const ESSAY_WEIGHTS: Record<EssayCategory, number> = {
  answers_prompt: 0.35,
  specificity: 0.3,
  values_fit: 0.2,
  structure: 0.15,
};

export type WordLimitStatus = "no_limit" | "short" | "within" | "over";

/** "short" means under 60% of the limit: usually a sign the essay is thin, not concise. */
export function wordLimitStatus(wordCount: number, limit: number | null | undefined): WordLimitStatus {
  if (!limit || limit <= 0) return "no_limit";
  if (wordCount > limit) return "over";
  if (wordCount < limit * 0.6) return "short";
  return "within";
}

export function clampScore(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/**
 * Overall essay score is a fixed formula over the model's category scores,
 * then capped by the length check. Over the limit caps at 70 (many providers
 * disqualify over-length essays); very short caps at 75.
 */
export function computeEssayOverall(scores: Partial<Record<EssayCategory, number>>, lengthStatus: WordLimitStatus): number {
  let total = 0;
  for (const key of ESSAY_CATEGORIES) total += clampScore(scores[key]) * ESSAY_WEIGHTS[key];
  let overall = clampScore(total);
  if (lengthStatus === "over") overall = Math.min(overall, 70);
  if (lengthStatus === "short") overall = Math.min(overall, 75);
  return overall;
}

// ---------------------------------------------------------------------------
// Revision comparison (essays and resumes)
// ---------------------------------------------------------------------------

export interface ScoreChange {
  key: string;
  from: number;
  to: number;
}

export interface ScoreComparison {
  improved: ScoreChange[];
  regressed: ScoreChange[];
  unchanged: string[];
}

/** A change smaller than `threshold` points is noise from the model, not progress. */
export function compareScores(
  previous: Record<string, number>,
  next: Record<string, number>,
  threshold: number = 3,
): ScoreComparison {
  const result: ScoreComparison = { improved: [], regressed: [], unchanged: [] };
  for (const key of Object.keys(next)) {
    if (!(key in previous)) continue;
    const from = clampScore(previous[key]);
    const to = clampScore(next[key]);
    if (to - from >= threshold) result.improved.push({ key, from, to });
    else if (from - to >= threshold) result.regressed.push({ key, from, to });
    else result.unchanged.push(key);
  }
  return result;
}

// ---------------------------------------------------------------------------
// Story reuse
// ---------------------------------------------------------------------------

export interface StoryUse {
  story_id: string;
  essay_id: string;
  provider: string | null;
}

export interface StoryOveruse {
  story_id: string;
  provider: string;
  essay_ids: string[];
}

/**
 * Reusing a story across providers is smart. Sending the same story to one
 * provider in two essays reads as a student with one story. Flag that.
 */
export function findStoryOveruse(uses: StoryUse[]): StoryOveruse[] {
  const groups = new Map<string, StoryOveruse>();
  for (const use of uses) {
    const provider = (use.provider || "").trim();
    if (!provider) continue;
    const key = `${use.story_id}\u0000${provider.toLowerCase()}`;
    const group = groups.get(key) ?? { story_id: use.story_id, provider, essay_ids: [] };
    if (!group.essay_ids.includes(use.essay_id)) group.essay_ids.push(use.essay_id);
    groups.set(key, group);
  }
  return Array.from(groups.values()).filter((g) => g.essay_ids.length > 1);
}

// ---------------------------------------------------------------------------
// Resume strengthening: scholarship criteria, GPA advice, fit score
// ---------------------------------------------------------------------------

export const CRITERION_KEYS = ["field", "service", "leadership", "gpa", "need"] as const;
export type CriterionKey = (typeof CRITERION_KEYS)[number];
export type CriterionEmphasis = "stated" | "implied" | "not_mentioned";

export interface ScholarshipCriterion {
  key: CriterionKey;
  emphasis: CriterionEmphasis;
  detail: string;
}

export interface ScholarshipCriteriaInput {
  name?: string | null;
  description?: string | null;
  min_gpa?: number | string | null;
  fields?: string[] | null;
  eligible_majors?: string[] | null;
  keywords?: string[] | null;
}

const CRITERION_PATTERNS: Record<CriterionKey, RegExp> = {
  field: /\b(major(?:ing)?|field of study|stem|engineering|computer science|business|nursing|education|journalism|pre-?med|biology|chemistry|mathematics|accounting|finance|arts?)\b/i,
  service: /\b(community service|volunteer(?:ing|ism)?|service to (?:others|the community)|civic|giving back)\b/i,
  leadership: /\b(leaders?(?:hip)?|led|president|captain|officer|initiative)\b/i,
  gpa: /\b(gpa|grade point|academic (?:merit|excellence|achievement)|honor roll|dean'?s list)\b/i,
  need: /\b(financial need|need-based|demonstrated need|fafsa|pell|low[- ]income|efc|sai)\b/i,
};

const CRITERION_LABEL: Record<CriterionKey, string> = {
  field: "Field of study",
  service: "Community service",
  leadership: "Leadership",
  gpa: "Academic record",
  need: "Financial need",
};

export function criterionLabel(key: CriterionKey): string {
  return CRITERION_LABEL[key];
}

/**
 * Which of the five criteria this scholarship cares about. "stated" comes
 * from verified eligibility rules; "implied" from the description text.
 */
export function deriveScholarshipCriteria(s: ScholarshipCriteriaInput): ScholarshipCriterion[] {
  const text = `${s.name ?? ""}\n${s.description ?? ""}\n${(s.keywords ?? []).join(" ")}`;
  const fields = [...(s.fields ?? []), ...(s.eligible_majors ?? [])].filter(Boolean);
  const minGpa = s.min_gpa == null || s.min_gpa === "" ? null : Number(s.min_gpa);

  return CRITERION_KEYS.map((key): ScholarshipCriterion => {
    if (key === "field" && fields.length > 0) {
      return { key, emphasis: "stated", detail: `Open to: ${fields.slice(0, 6).join(", ")}` };
    }
    if (key === "gpa" && minGpa != null && Number.isFinite(minGpa)) {
      return { key, emphasis: "stated", detail: `Minimum GPA ${minGpa.toFixed(2)}` };
    }
    const m = CRITERION_PATTERNS[key].exec(text);
    if (m) return { key, emphasis: "implied", detail: `Description mentions "${m[0]}"` };
    return { key, emphasis: "not_mentioned", detail: "" };
  });
}

export type GpaDecision = "show" | "omit" | "unknown";

export interface GpaAdvice {
  decision: GpaDecision;
  student_gpa: number | null;
  min_gpa: number | null;
  reason: string;
}

export function adviseGpa(studentGpa: number | string | null | undefined, minGpa: number | string | null | undefined): GpaAdvice {
  const gpa = studentGpa == null || studentGpa === "" ? null : Number(studentGpa);
  const min = minGpa == null || minGpa === "" ? null : Number(minGpa);
  const g = gpa != null && Number.isFinite(gpa) ? gpa : null;
  const m = min != null && Number.isFinite(min) ? min : null;

  if (g == null) {
    return { decision: "unknown", student_gpa: null, min_gpa: m, reason: "Add your GPA to your profile so we can tell you whether to list it." };
  }
  if (m != null && g < m) {
    return {
      decision: "omit",
      student_gpa: g,
      min_gpa: m,
      reason: `Your ${g.toFixed(2)} is under this scholarship's ${m.toFixed(2)} minimum. Check the rules before applying; if you still apply, don't lead with GPA.`,
    };
  }
  if (m != null) {
    return {
      decision: "show",
      student_gpa: g,
      min_gpa: m,
      reason: `This scholarship sets a ${m.toFixed(2)} minimum and your ${g.toFixed(2)} clears it. List it so the reader doesn't have to wonder.`,
    };
  }
  if (g >= 3.0) {
    return { decision: "show", student_gpa: g, min_gpa: null, reason: `No minimum is listed, and a ${g.toFixed(2)} helps you. Keep it on.` };
  }
  return {
    decision: "omit",
    student_gpa: g,
    min_gpa: null,
    reason: "No minimum is listed, so leave GPA off and let your experience lead. Have it ready if the form asks.",
  };
}

export type CoverageStatus = "strong" | "weak" | "missing";

export interface CriterionCoverage {
  key: CriterionKey;
  status: CoverageStatus;
}

const EMPHASIS_WEIGHT: Record<CriterionEmphasis, number> = { stated: 3, implied: 2, not_mentioned: 0.5 };
const COVERAGE_CREDIT: Record<CoverageStatus, number> = { strong: 1, weak: 0.5, missing: 0 };

/**
 * Fit score is computed here, never taken from the model: each criterion's
 * coverage (judged by the model, against anchored resume lines) weighted by
 * how much this scholarship cares about it.
 */
export function computeFitScore(criteria: ScholarshipCriterion[], coverage: CriterionCoverage[]): number {
  let earned = 0;
  let possible = 0;
  for (const c of criteria) {
    const weight = EMPHASIS_WEIGHT[c.emphasis];
    const cov = coverage.find((x) => x.key === c.key);
    possible += weight;
    earned += weight * (cov ? COVERAGE_CREDIT[cov.status] : 0);
  }
  if (possible === 0) return 0;
  return clampScore((earned / possible) * 100);
}
