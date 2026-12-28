// Reconciles LLM resume advice against deterministic facts extracted from
// the resume text itself.
//
// Why this exists: the review model's coach's notes are LLM-generated, and
// the rubric actively pushes it toward "surface your GPA" / "add a GitHub
// link" style tailoring. In a live demo it told a student to "Add GPA" and
// "Include a GitHub link" on a resume where both were already on the page —
// the deterministic checks verified contact info and sections, but nothing
// cross-checked the advice against what was actually present, so the page
// contradicted itself.
//
// Rule: advice that tells a student to ADD something already detected on
// the page (or claims it is missing) is dropped. Advice about placement,
// prominence, or quality of something present is kept — that can still be
// valid coaching.
//
// This file is duplicated verbatim at src/lib/resumeAdvice.ts (client, so
// already-stored reviews render reconciled) and
// supabase/functions/_shared/resume-advice.ts (edge function, so new
// reviews are stored reconciled). Keep the two copies identical, same
// convention as eligibility.ts / proCoaching.ts.

export interface ResumeFacts {
  has_gpa: boolean;
  has_github_link: boolean;
  has_linkedin_link: boolean;
  has_email: boolean;
  has_phone: boolean;
  has_contact_info: boolean;
  sections_found: string[];
}

const SECTION_PATTERNS: Record<string, RegExp> = {
  education: /\beducation\b/i,
  experience: /\b(experience|employment|work history)\b/i,
  skills: /\bskills?\b/i,
  projects: /\bprojects?\b/i,
};

export function detectResumeFacts(resumeText: string): ResumeFacts {
  const text = resumeText || "";
  const hasEmail = /[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(text);
  const hasPhone = /\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/.test(text);
  return {
    // A GPA label, or an explicit x.x/4.0 figure. A bare decimal is not
    // enough — resumes are full of unrelated numbers.
    has_gpa: /\bgpa\b/i.test(text) || /\b[0-4]\.\d{1,2}\s*\/\s*4\.0\b/.test(text),
    // The link itself, not just the word "GitHub" in a skills list —
    // "add a GitHub link" is legitimate advice for the latter.
    has_github_link: /github\.(com|io)\//i.test(text),
    has_linkedin_link: /linkedin\.com\//i.test(text),
    has_email: hasEmail,
    has_phone: hasPhone,
    has_contact_info: hasEmail || hasPhone,
    sections_found: Object.keys(SECTION_PATTERNS).filter((key) => SECTION_PATTERNS[key].test(text)),
  };
}

interface AdviceTopic {
  present: (facts: ResumeFacts) => boolean;
  // How the topic is named in advice text.
  mention: RegExp;
  // "add a projects section" — verb immediately governing the topic.
  // Section topics require the word "section" so "add metrics to your
  // experience section" is not mistaken for "add an experience section".
  addPattern: RegExp;
  isSection: boolean;
}

const ADD_VERBS = "(?:add|include|list|insert|mention|provide|state|put|show|surface)";

function topic(mention: string, present: (facts: ResumeFacts) => boolean, sectionName?: string): AdviceTopic {
  const target = sectionName ? `(?:${sectionName})\\s+section` : `(?:${mention})`;
  return {
    present,
    mention: new RegExp(`\\b(?:${mention})\\b`, "i"),
    // Sections: the verb must directly govern the section ("add a projects
    // section"), not merely appear in the same sentence ("add metrics to
    // your projects section entries" is valid coaching, kept).
    addPattern: sectionName
      ? new RegExp(`\\b${ADD_VERBS}\\s+(?:a\\s+|an\\s+|your\\s+|the\\s+)?${target}\\b`, "i")
      : new RegExp(`\\b${ADD_VERBS}\\b[^.!?]{0,30}?\\b${target}\\b`, "i"),
    isSection: !!sectionName,
  };
}

const TOPICS: AdviceTopic[] = [
  topic("gpa|grade point average", (f) => f.has_gpa),
  topic("github", (f) => f.has_github_link),
  topic("linkedin", (f) => f.has_linkedin_link),
  topic("e-?mail(?: address)?", (f) => f.has_email),
  topic("phone(?: number)?", (f) => f.has_phone),
  topic("contact (?:info|information|details)", (f) => f.has_contact_info),
  topic("education section", (f) => f.sections_found.includes("education"), "education"),
  topic("experience section|work history section|employment section", (f) => f.sections_found.includes("experience"), "experience|work history|employment"),
  topic("skills section", (f) => f.sections_found.includes("skills"), "skills?"),
  topic("projects? section", (f) => f.sections_found.includes("projects"), "projects?"),
];

// Placement/prominence coaching about something present is still valid —
// only "add it / it's missing" advice is stale.
const PROMINENCE = /\b(prominent\w*|higher|at the top|more (?:clearly|visible)|stand out|move|moving|relocate)\b/i;

// "your GPA is missing", "no GitHub link", "doesn't list contact info", …
function claimsMissing(text: string, t: AdviceTopic): boolean {
  const mention = t.mention.source;
  // Sections get tighter windows: "without numbers in your experience
  // section" must not read as "the experience section is missing".
  const near = t.isSection ? "{0,12}" : "{0,30}";
  const nearer = t.isSection ? "{0,8}" : "{0,20}";
  const patterns = [
    new RegExp(`\\b(?:missing|absent|nowhere to be found)\\b[^.!?]{0,30}?\\b(?:${mention})\\b`, "i"),
    new RegExp(`\\b(?:${mention})\\b[^.!?]{0,30}?\\b(?:is missing|is absent|not (?:listed|included|shown|present|visible)|isn't (?:listed|included|shown|present|visible))\\b`, "i"),
    new RegExp(`\\b(?:no|without|lacks?|lacking)\\b[^.!?]{0,20}?\\b(?:${mention})\\b`, "i"),
    new RegExp(`\\b(?:doesn't|does not|didn't|did not|fails? to)\\b[^.!?]{0,20}?\\b(?:include|list|show|mention|state)\\b[^.!?]{0,20}?\\b(?:${mention})\\b`, "i"),
  ];
  return patterns.some((re) => re.test(text));
}

export function isStaleAdvice(text: string, facts: ResumeFacts): boolean {
  if (!text) return false;
  if (PROMINENCE.test(text)) return false;
  return TOPICS.some(
    (t) => t.present(facts) && t.mention.test(text) && (t.addPattern.test(text) || claimsMissing(text, t)),
  );
}

export interface AdviceEdit {
  type?: string;
  comment?: string;
  replacement?: string;
}

// Drop edits whose comment tells the student to add something already on
// the page, and "add" edits whose inserted text is itself the thing that
// is already present (e.g. inserting "GPA: 3.6" under Education when a
// GPA is already listed).
export function reconcileEdits<T extends AdviceEdit>(edits: T[], facts: ResumeFacts): T[] {
  return (edits || []).filter((edit) => {
    if (isStaleAdvice(edit.comment || "", facts)) return false;
    if (edit.type === "add" && edit.replacement) {
      const replacement = edit.replacement;
      const duplicatesPresent =
        (facts.has_gpa && /\bgpa\b\s*[:\-]?\s*[0-4]\.\d/i.test(replacement)) ||
        (facts.has_github_link && /github\.(com|io)\//i.test(replacement)) ||
        (facts.has_linkedin_link && /linkedin\.com\//i.test(replacement)) ||
        (facts.has_email && /[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(replacement)) ||
        (facts.has_phone && /\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/.test(replacement));
      if (duplicatesPresent) return false;
    }
    return true;
  });
}

// Sentence-level version for free-text summary / tailored note: drop only
// the stale sentence, keep the rest.
export function reconcileAdviceText(text: string, facts: ResumeFacts): string {
  if (!text) return text;
  const sentences = text.match(/[^.!?]+[.!?]+["']?\s*|[^.!?]+$/g) || [text];
  return sentences
    .filter((sentence) => !isStaleAdvice(sentence, facts))
    .join("")
    .trim();
}

// ---------------------------------------------------------------------------
// Invented facts
// ---------------------------------------------------------------------------
// Asked to add "measurable results", the model makes them up: seen live,
// "cutting deployment time by 15%" and a GitHub address the student doesn't
// have. A student who accepts that edit puts a false claim on an application.
// Suggested text may only use numbers, links and names already on the page;
// anything the student must supply goes in [brackets].

const NUMBER_WORDS: Record<string, string> = {
  two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9",
  ten: "10", eleven: "11", twelve: "12", twenty: "20", thirty: "30", forty: "40", fifty: "50",
  hundred: "100", hundreds: "100", dozen: "12", dozens: "12", thousand: "1000", thousands: "1000",
};
const NUMBER_TOKEN = new RegExp(`\\d+(?:,\\d{3})*(?:\\.\\d+)?|\\b(?:${Object.keys(NUMBER_WORDS).join("|")})\\b`, "gi");
const LINK_TOKEN = /\b(?:https?:\/\/|www\.)\S+|\b[\w-]+\.(?:com|io|org|net|edu|dev|app|me)\b\S*|[\w.+-]+@[\w-]+\.\w+/gi;
// Labels and headings a suggestion may add without claiming anything.
const NEUTRAL_NAMES = new Set([
  "i", "github", "linkedin", "gpa", "portfolio", "education", "experience", "projects", "project",
  "skills", "summary", "leadership", "activities", "certifications", "awards", "honors", "coursework",
  "relevant", "technical", "technologies", "tools", "expected", "present",
]);

function normalizeText(text: string): string {
  return (text || "").replace(/[\u2010-\u2015\u2212]/g, "-").replace(/[\u2018\u2019]/g, "'").replace(/\u00a0|\u202f/g, " ");
}

function numbersIn(text: string): string[] {
  // "20%" and "20 interns" are different facts, so percentages keep their sign.
  return [...text.matchAll(NUMBER_TOKEN)].map((m) => {
    const value = NUMBER_WORDS[m[0].toLowerCase()] ?? String(Number(m[0].replace(/,/g, "")));
    return /^\s?(?:%|percent\b)/i.test(text.slice(m.index + m[0].length)) ? `${value}%` : value;
  });
}

// Capitalized words that aren't just starting a sentence, bullet or line.
function namesIn(text: string): string[] {
  const names: string[] = [];
  for (const m of text.matchAll(/[A-Za-z][A-Za-z0-9+#]*(?:\.[A-Za-z]+)?/g)) {
    if (!/[A-Z]/.test(m[0])) continue;
    const before = text.slice(0, m.index).trimEnd();
    const startsPhrase = before === "" || /[.!?;\u2022\u25cf|\n-]$/.test(before);
    // Mixed or all caps ("AWS", "JavaScript") is a name wherever it sits.
    const plainWord = /^[A-Z][a-z]*$/.test(m[0]);
    if (!(startsPhrase && plainWord)) names.push(m[0].toLowerCase());
  }
  return names;
}

/** True when suggested text states a number, link or name that isn't in the known text. */
export function inventsFacts(suggestion: string, knownText: string): boolean {
  const text = normalizeText(suggestion).replace(/\[[^\]]*\]/g, " ");
  const known = normalizeText(knownText);
  const knownLower = known.toLowerCase();

  const links = text.match(LINK_TOKEN) || [];
  if (links.some((l) => !knownLower.includes(l.toLowerCase().replace(/[.,;)]+$/, "")))) return true;

  const prose = text.replace(LINK_TOKEN, " ");
  const knownNumbers = new Set(numbersIn(known));
  // "1" is skipped: "1 of 20" and "one of 20" both read as ordinary wording.
  if (numbersIn(prose).some((n) => n !== "1" && !knownNumbers.has(n))) return true;

  const knownWords = new Set(knownLower.match(/[a-z][a-z0-9+#]*(?:\.[a-z]+)?/g) || []);
  return namesIn(prose).some((n) => !knownWords.has(n) && !NEUTRAL_NAMES.has(n));
}

/**
 * Turns any edit whose suggested text invents a fact into a margin note: the
 * coach's comment still points at the line, but nothing false is offered.
 */
export function removeInventedFacts<T extends AdviceEdit>(edits: T[], knownText: string): T[] {
  return (edits || []).map((edit) =>
    edit.replacement && inventsFacts(edit.replacement, knownText)
      ? { ...edit, type: "note", replacement: "" }
      : edit,
  );
}
