// Turns the pre-publish AI run-through's eligibility read of a sponsor page
// into an eligibility_rules row, so new scholarships arrive classified instead
// of open to everyone.
//
// Used by: scholarship-audit (promotion of staged rows). Pure, no I/O, so it
// runs under Deno and under `npm test` (Node).
//
// Fail-closed: anything we can't map confidently becomes a HOLD (the row stays
// in needs_review for an admin) rather than a promotion that matches every
// student. Unknown identity requirements are kept (they put the award in
// "You may qualify", never in a student's $ total).

import { FIELD_FAMILIES, type ClassYear, type Gender } from "./eligibility.ts";

export const AUC_SCHOOLS = ["morehouse", "spelman", "clark_atlanta", "morris_brown"] as const;
/** UNCF members among the AUC schools. Morris Brown is not one (decided 2026-11-16). */
export const UNCF_AUC_SCHOOLS = ["morehouse", "spelman", "clark_atlanta"];

const CLASS_YEARS: ClassYear[] = ["freshman", "sophomore", "junior", "senior"];

/** Known identity tags. Anything else the AI returns is slugged and kept. */
export const IDENTITY_TAGS = [
  "black", "underrepresented_minority", "hbcu", "minority_serving_institution",
  "first_generation", "low_income", "disability", "lgbtq", "veteran", "foster_youth",
  "hispanic_latino", "native_american", "asian_pacific_islander", "program_member",
  "organization_member", "state_resident", "county_resident", "athlete", "parent",
];

/** Prompt text appended to the run-through so the model returns an "eligibility" object. */
export const ELIGIBILITY_PROMPT = `- "eligibility": an object describing WHO can apply, read only from the sponsor page's stated requirements (not the scholarship's name). Keys:
  - "gender": "any", "female" or "male". "female" only if the page says women/female applicants only; likewise "male".
  - "fields": array of field families the applicant's major must fall in, chosen ONLY from: ${FIELD_FAMILIES.join(", ")}. Empty array if any major can apply. Use the broadest family that fits ("stem" for "any STEM major").
  - "class_years": array of current undergraduate years that may apply, from: freshman, sophomore, junior, senior. Empty array if all four can apply. "rising juniors" = sophomore; "graduating seniors" = senior.
  - "enrollment_level": "grad_enrolled" if applicants must already be enrolled in a graduate/doctoral program, "professional" if they must be in a professional program (MD/JD/etc.), "grad_bound" if the award funds graduate/professional school for current seniors applying to go, otherwise "undergrad". When unsure between grad_enrolled and grad_bound, choose "grad_enrolled" (held from undergrad matching until reviewed).
  - "min_gpa": the minimum GPA on a 4.0 scale as a number, or null if none is stated.
  - "identity": array of requirements about who the applicant is that a transcript can't show, from: ${IDENTITY_TAGS.join(", ")}. Use "program_member" when applicants must already belong to a named program (e.g. "must be an Achieve Atlanta Scholar") and "organization_member" for a sponsor org/chapter membership. Do NOT include citizenship or residency in the United States. Empty array if none.
  - "schools": array of AUC schools that are explicitly named as eligible, from: morehouse, spelman, clark_atlanta, morris_brown. Empty array if the award is not limited to named schools.
  - "uncf_members_only": true if only students at UNCF member institutions may apply, else false.
  - "requires_nomination": true if a school, dean or chapter must nominate the student, else false.
  - "confidence": "high", "medium" or "low" -- how clearly the page states these requirements.`;

export interface IngestRules {
  gender: Gender;
  fields: string[];
  enrollment_level: "undergrad" | "grad_bound" | "grad_enrolled" | "professional";
  identity: string[];
  requires_nomination: boolean;
  min_gpa: number | null;
  eligible_schools: string[];
}

export interface IngestClassification {
  rules: IngestRules;
  /** Comma list for scholarships.allowed_class_years, or null for all years. */
  allowed_class_years: string | null;
  /** Non-empty = do not promote; keep in needs_review. */
  holdReasons: string[];
  /** One line for audit_criteria / the admin console. */
  summary: string;
}

const slug = (s: unknown) => String(s ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

function strArray(v: unknown): string[] | null {
  if (v === null || v === undefined) return [];
  if (!Array.isArray(v)) return null;
  return v.map(slug).filter((s) => s && s !== "any" && s !== "none" && s !== "all");
}

function gpa(v: unknown): number | null | undefined {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 4.0) return undefined; // undefined = unusable
  return n === 0 ? null : n;
}

/**
 * @param raw     the AI's "eligibility" object (untrusted)
 * @param staged  what the scraper already captured on the staging row
 */
export function classifyEligibility(
  raw: unknown,
  staged: { min_gpa?: number | string | null; allowed_class_years?: string[] | string | null } = {},
): IngestClassification {
  const hold: string[] = [];
  const r = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : null) as Record<string, unknown> | null;
  if (!r) hold.push("AI did not return eligibility requirements");
  const e = r ?? {};

  // Confidence
  const conf = slug(e.confidence);
  if (r && conf === "low") hold.push("eligibility requirements unclear on the page (low confidence)");

  // Gender
  const gRaw = slug(e.gender ?? "any");
  const gMap: Record<string, Gender> = { any: "any", none: "any", female: "female", women: "female", woman: "female", male: "male", men: "male", man: "male" };
  const gender = gMap[gRaw];
  if (!gender) hold.push(`unrecognized gender requirement "${gRaw}"`);

  // Fields
  const fieldsIn = strArray(e.fields);
  let fields: string[] = [];
  if (fieldsIn === null) hold.push("fields is not a list");
  else {
    fields = Array.from(new Set(fieldsIn.filter((f) => FIELD_FAMILIES.includes(f))));
    const unknown = fieldsIn.filter((f) => !FIELD_FAMILIES.includes(f));
    // A restriction we can't map would otherwise become "open to every major".
    if (unknown.length && fields.length === 0) hold.push(`field of study not in our families (${unknown.join(", ")})`);
  }

  // Class years: intersect the scraper's and the page's; stricter wins.
  const yearsIn = strArray(e.class_years);
  if (yearsIn === null) hold.push("class_years is not a list");
  const aiYears = (yearsIn ?? []).filter((y): y is ClassYear => (CLASS_YEARS as string[]).includes(y));
  if (yearsIn && yearsIn.length && aiYears.length === 0) hold.push(`unrecognized class years (${yearsIn.join(", ")})`);
  const stagedRaw = Array.isArray(staged.allowed_class_years) ? staged.allowed_class_years : String(staged.allowed_class_years ?? "").split(",");
  const stagedYears = stagedRaw.map(slug).filter((y): y is ClassYear => (CLASS_YEARS as string[]).includes(y));
  let years: ClassYear[] = aiYears.length && stagedYears.length
    ? aiYears.filter((y) => stagedYears.includes(y))
    : aiYears.length ? aiYears : stagedYears;
  if (aiYears.length && stagedYears.length && years.length === 0) hold.push(`scraped class years (${stagedYears.join(", ")}) and page (${aiYears.join(", ")}) disagree`);

  // Enrollment level
  const lvl = slug(e.enrollment_level ?? "undergrad");
  // Fail closed: ambiguous "graduate" means already enrolled (excluded from
  // undergrad matching), not grad-bound (matched to seniors).
  const enrollment_level =
    lvl === "grad_bound" ? "grad_bound"
    : lvl === "grad_enrolled" || lvl === "graduate" || lvl === "grad" || lvl === "doctoral" ? "grad_enrolled"
    : lvl === "professional" ? "professional"
    : "undergrad";
  if (enrollment_level === "grad_bound") years = ["senior"];

  // GPA: stricter of scraper and page
  const aiGpa = gpa(e.min_gpa);
  if (aiGpa === undefined) hold.push(`unusable min_gpa "${String(e.min_gpa)}"`);
  const stagedGpa = gpa(staged.min_gpa);
  const gpas = [aiGpa, stagedGpa].filter((n): n is number => typeof n === "number");
  const min_gpa = gpas.length ? Math.max(...gpas) : null;

  // Identity: keep everything (unknown tags still route to "You may qualify").
  const idIn = strArray(e.identity);
  if (idIn === null) hold.push("identity is not a list");
  const identity = Array.from(new Set((idIn ?? []).filter((t) => !/citizen|permanent_resident|daca|visa|immigra/.test(t))));

  // Schools
  const schoolsIn = strArray(e.schools);
  if (schoolsIn === null) hold.push("schools is not a list");
  let eligible_schools = (schoolsIn ?? []).filter((s) => (AUC_SCHOOLS as readonly string[]).includes(s));
  if (schoolsIn && schoolsIn.length && eligible_schools.length === 0) hold.push(`named schools are not AUC schools (${schoolsIn.join(", ")})`);
  if (e.uncf_members_only === true) {
    eligible_schools = eligible_schools.length ? eligible_schools.filter((s) => UNCF_AUC_SCHOOLS.includes(s)) : [...UNCF_AUC_SCHOOLS];
  }
  eligible_schools = Array.from(new Set(eligible_schools));

  const requires_nomination = e.requires_nomination === true;

  const rules: IngestRules = { gender: gender ?? "any", fields, enrollment_level, identity, requires_nomination, min_gpa, eligible_schools };
  const parts = [
    gender && gender !== "any" ? `${gender} only` : null,
    fields.length ? `fields: ${fields.join("/")}` : null,
    years.length && years.length < 4 ? `years: ${years.join("/")}` : null,
    enrollment_level === "grad_bound" ? "grad-bound"
      : enrollment_level === "grad_enrolled" ? "grad-enrolled"
      : enrollment_level === "professional" ? "professional-program" : null,
    min_gpa !== null ? `GPA ${min_gpa}` : null,
    identity.length ? `identity: ${identity.join("/")}` : null,
    eligible_schools.length ? `schools: ${eligible_schools.join("/")}` : null,
    requires_nomination ? "nomination" : null,
  ].filter(Boolean);
  return {
    rules,
    allowed_class_years: years.length && years.length < 4 ? CLASS_YEARS.filter((y) => years.includes(y)).join(",") : null,
    holdReasons: hold,
    summary: parts.length ? parts.join("; ") : "open to all AUC undergrads",
  };
}
