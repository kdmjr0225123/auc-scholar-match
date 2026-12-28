// Elevaid Pro coaching logic: the deterministic half of resume strengthening
// and essay critique. The model judges; this file decides anything that can
// be checked by code, so the result can't be talked into a wrong answer.
//
// This file is copied byte-for-byte to supabase/functions/_shared/proCoaching.ts
// (CI runs cmp on the pair). Keep it dependency-free and runnable by both
// Node's --experimental-strip-types and Deno: no enums, no imports.

export const PRO_RUBRIC_VERSION = "pro-1.0";
// 1.1: the fit score counts only what the listing asks a resume to show.
export const RESUME_RUBRIC_VERSION = "pro-resume-1.1";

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
// or shown. Same for "Try: ..." / "Rewrite it as ..." style suggestions,
// colon-introduced payloads, fenced/blockquoted passages, and bare
// first-person narrative sentences that are not in the draft (coaching
// talks to the student; a rewrite talks as the student).

export const EXAMPLE_PHRASE_MAX_WORDS = 8;
export const REDACTION_TEXT = "[example removed: say this in your own words]";

export interface GuardrailResult {
  text: string;
  redactions: number;
}

const QUOTE_PATTERN = /"([^"]+)"|\u201C([^\u201D]+)\u201D/g;
// Widened suggestion triggers: colon-introduced payloads, read/sound forms,
// "here is a stronger opening", "for example, write ...". False positives
// (a redacted coaching sentence) are cheaper than false negatives (a passed
// rewrite breaks the "your words" promise), so this errs wide.
const SUGGESTION_PATTERN =
  /\b(?:try(?: writing| saying)?|instead,? (?:write|say)|rewrite (?:it|this)(?: as)?|you could (?:write|say)|consider (?:writing|saying)|change (?:it|this) to|replace (?:it|this) with|here(?:'s|\u2019s| is) (?:a|an|one|how)|(?:could|should|might) (?:read|sound|say|open|start|begin)(?: like)?|(?:a|one) (?:stronger|better|tighter) (?:version|opening|line|sentence)(?: would be| is)?|for example,? (?:write|say))(?:\s*:\s*|\s+)(.+)$/i;
// Coaching talks TO the student (second person, questions); a rewrite talks
// AS the student (first-person narrative). That split is the highest-signal
// heuristic for a bare rewrite sentence with no trigger phrase at all.
const COACHING_MARKERS = /\b(you|your|yours|consider|try|notice|ask|because)\b/i;

function looksLikeStudentVoice(sentence: string, maxWords: number): boolean {
  const s = sentence.trim();
  if (s.endsWith("?")) return false; // questions coach
  if (countWords(s) <= maxWords) return false;
  if (COACHING_MARKERS.test(s)) return false; // talking to the student
  return /\bI\b/.test(s) || /^(my|we|our)\b/i.test(s); // talking as the student
}

export function enforceNoRewrite(text: string, studentDraft: string, maxWords: number = EXAMPLE_PHRASE_MAX_WORDS): GuardrailResult {
  if (!text) return { text: "", redactions: 0 };
  const draftNorm = normalizeForMatch(studentDraft || "");
  let redactions = 0;

  const isStudentWords = (fragment: string) => {
    const n = normalizeForMatch(fragment)
      .replace(/^["\u201C]|["\u201D]$/g, "")
      .replace(/[.!?]+$/, "")
      .trim();
    return n.length > 0 && draftNorm.includes(n);
  };
  // A sentence anchored on a quote of the student's own words is critique
  // about that quote, not a rewrite, even if it is first-person.
  const hasStudentAnchor = (sentence: string) => {
    for (const m of sentence.matchAll(QUOTE_PATTERN)) {
      const inner = (m[1] ?? m[2] ?? "").trim();
      if (inner && isStudentWords(inner)) return true;
    }
    return false;
  };

  let out = text.replace(QUOTE_PATTERN, (whole, a: string | undefined, b: string | undefined) => {
    const inner = (a ?? b ?? "").trim();
    if (countWords(inner) <= maxWords || isStudentWords(inner)) return whole;
    redactions++;
    return REDACTION_TEXT;
  });

  // Fenced blocks and blockquotes are how a model hands over a finished
  // passage; redact the whole block unless it is the student's own words.
  out = out.replace(/```[^\n]*\n([\s\S]*?)```/g, (whole, body: string) => {
    if (countWords(body) <= maxWords || isStudentWords(body.trim())) return whole;
    redactions++;
    return REDACTION_TEXT;
  });

  const redactSentence = (sentence: string, prevEndedWithColon: boolean): string => {
    if (!sentence.trim() || sentence.includes(REDACTION_TEXT)) return sentence;
    if (hasStudentAnchor(sentence) || isStudentWords(sentence)) return sentence;

    const m = SUGGESTION_PATTERN.exec(sentence);
    if (m) {
      const suggestion = m[1].replace(/[.!?]+$/, "").trim();
      if (countWords(suggestion) > maxWords && !isStudentWords(suggestion)) {
        redactions++;
        return sentence.slice(0, m.index).trimEnd() + (m.index > 0 ? " " : "") + REDACTION_TEXT;
      }
      return sentence;
    }

    // Colon payload: "A stronger opening: <full declarative sentence>".
    const colon = /^([^:]{1,80}):\s+(.+)$/.exec(sentence.trim());
    if (colon && /\b(opening|line|sentence|version|example|this|following)\b/i.test(colon[1])) {
      const payload = colon[2].replace(/[.!?]+$/, "").trim();
      if (!payload.endsWith("?") && countWords(payload) > maxWords && !isStudentWords(payload)) {
        redactions++;
        return `${colon[1]}: ${REDACTION_TEXT}`;
      }
    }

    // A declarative sentence following a colon lead-in, or a bare
    // first-person narrative sentence, is a supplied rewrite.
    const bare = sentence.trim().replace(/^(?:[-*\u2022]|\d+[.)])\s+/, "");
    const colonFollowOn =
      prevEndedWithColon && !bare.endsWith("?") && countWords(bare) > maxWords;
    if (colonFollowOn || looksLikeStudentVoice(bare, maxWords)) {
      redactions++;
      const marker = /^(\s*(?:[-*\u2022]|\d+[.)])\s+)/.exec(sentence)?.[1] ?? "";
      return marker + REDACTION_TEXT;
    }
    return sentence;
  };

  // Per line so list items and blockquotes are judged individually and
  // line structure survives; sentences within a line are judged in order
  // so a trigger sentence's follow-on rewrite is caught too.
  let prevLineEndedWithColon = false;
  out = out
    .split("\n")
    .map((line) => {
      const quote = /^\s*>\s?(.*)$/.exec(line);
      if (quote) {
        prevLineEndedWithColon = false;
        if (countWords(quote[1]) <= maxWords || isStudentWords(quote[1].trim()) || quote[1].includes(REDACTION_TEXT)) return line;
        redactions++;
        return REDACTION_TEXT;
      }
      let prevEndedWithColon = prevLineEndedWithColon;
      const sentences = line.split(/(?<=[.!?])\s+/);
      const done = sentences.map((sentence) => {
        const result = redactSentence(sentence, prevEndedWithColon);
        prevEndedWithColon = sentence.trimEnd().endsWith(":");
        return result;
      });
      prevLineEndedWithColon = line.trimEnd().endsWith(":");
      return done.join(" ");
    })
    .join("\n");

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

/**
 * Removes sentences about financial need from resume feedback. Need is shown
 * on the application form, so a resume can't be faulted for leaving it out.
 */
export function dropNeedAdvice(text: string): string {
  const sentences = text.match(/[^.!?]+(?:[.!?](?!\s|$)[^.!?]*)*[.!?]*\s*/g) ?? [];
  return sentences.filter((s) => !/\b(?:financial(?:ly)?[- ](?:need|hardship)|need[- ](?:based|statement)|statement of need|demonstrated need)\b/i.test(s)).join("").trim();
}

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

const EMPHASIS_WEIGHT: Record<CriterionEmphasis, number> = { stated: 3, implied: 2, not_mentioned: 0 };
const COVERAGE_CREDIT: Record<CoverageStatus, number> = { strong: 1, weak: 0.5, missing: 0 };

/**
 * The criteria a resume can fairly be scored on for this scholarship. Left out:
 *  - anything the listing never mentions
 *  - financial need, which is proven on forms, not on a resume
 *  - GPA when our own advice is to leave it off
 */
export function scoredCriteria<T extends { key: CriterionKey; emphasis: CriterionEmphasis }>(
  criteria: T[],
  gpaDecision?: GpaDecision,
): T[] {
  return criteria.filter(
    (c) => c.emphasis !== "not_mentioned" && c.key !== "need" && !(c.key === "gpa" && gpaDecision === "omit"),
  );
}

/**
 * Fit score is computed here, never taken from the model: each scored
 * criterion's coverage (judged by the model, against anchored resume lines)
 * weighted by how much this scholarship cares about it. Null when the listing
 * gives nothing to score a resume on.
 */
export function computeFitScore(
  criteria: Pick<ScholarshipCriterion, "key" | "emphasis">[],
  coverage: CriterionCoverage[],
  gpaDecision?: GpaDecision,
): number | null {
  let earned = 0;
  let possible = 0;
  for (const c of scoredCriteria(criteria, gpaDecision)) {
    const weight = EMPHASIS_WEIGHT[c.emphasis];
    const cov = coverage.find((x) => x.key === c.key);
    possible += weight;
    earned += weight * (cov ? COVERAGE_CREDIT[cov.status] : 0);
  }
  if (possible === 0) return null;
  return clampScore((earned / possible) * 100);
}
