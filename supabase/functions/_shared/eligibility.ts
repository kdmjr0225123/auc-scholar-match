// Single source of truth for "does this student qualify for this scholarship".
//
// Used by: src/pages/Dashboard.tsx (via src/lib/eligibility.ts, a byte-for-byte
// copy — keep them identical), synthetic-coverage-check, match-digest,
// scholarship-reminders. If you change a rule here, copy the file to
// src/lib/eligibility.ts and redeploy those functions.
//
// Rules, in plain terms:
//   - Every stated criterion is a HARD exclude: school, grad-year range, class
//     year, GPA, major / field of study, gender, grad-school-only,
//     already-in-grad-school.
//   - Gender: Morehouse = men, Spelman = women. Coed schools (Clark Atlanta,
//     Morris Brown) still see gender-specific awards, labeled "Women only" /
//     "Men only" so the student can judge.
//   - Identity criteria we can't check (disability, LGBTQ+, low income...) put
//     a scholarship in "You may qualify": shown separately, never counted in
//     the student's $ total.
//   - Missing data on the scholarship side = no restriction. Missing data on
//     the student side never excludes them, except a field-restricted award,
//     which needs a known major.

export type ClassYear = "freshman" | "sophomore" | "junior" | "senior";
export type Gender = "any" | "female" | "male";

export interface StudentLike {
  school?: string | null;
  gpa?: number | string | null;
  major?: string | null;
  graduation_year?: number | null;
}

export interface RulesLike {
  min_gpa?: number | string | null;
  max_gpa?: number | string | null;
  eligible_schools?: string[] | null;
  eligible_majors?: string[] | null;
  graduation_year_min?: number | null;
  graduation_year_max?: number | null;
  gender?: Gender | string | null;
  fields?: string[] | null;
  enrollment_level?: "undergrad" | "grad_bound" | "grad_enrolled" | "professional" | string | null;
  identity?: string[] | null;
  requires_nomination?: boolean | null;
}

export interface ScholarshipLike {
  min_gpa?: number | string | null;
  allowed_class_years?: string | string[] | null;
}

export interface EligibilityResult {
  /** Student meets every criterion we can check. */
  eligible: boolean;
  /** Eligible on paper, but depends on something we can't check: show in "You may qualify", not in the $ total. */
  mayQualify: boolean;
  /** Short tags for the card: "Women only", "For grad school", "Needs campus nomination"... */
  labels: string[];
  /** 70 for open-to-everyone, +10 per specific criterion the student meets, max 100. */
  score: number;
  pass: string[];
  fail: string[];
}

const ALL_YEARS: ClassYear[] = ["freshman", "sophomore", "junior", "senior"];

const SCHOOL_GENDER: Record<string, Gender> = { morehouse: "male", spelman: "female" };

/** Identity criteria every AUC student meets (all four schools are HBCUs). */
const AUC_IDENTITIES = new Set(["black", "underrepresented_minority", "hbcu", "minority_serving_institution"]);

/** Field family -> majors (names exactly as in src/constants/majors.ts). */
const FAMILIES: Record<string, string[]> = {
  business: ["Accounting", "Business Administration", "Economics", "Finance", "Marketing", "Management", "Entrepreneurship", "International Business"],
  accounting: ["Accounting"],
  finance: ["Finance", "Accounting", "Economics"],
  economics: ["Economics"],
  actuarial: ["Mathematics", "Finance", "Economics", "Data Science"],
  risk_management: ["Finance", "Business Administration", "Economics", "Mathematics", "Accounting", "Management"],
  computing: ["Computer Science", "Computer Engineering", "Data Science", "Information Technology", "Cybersecurity"],
  engineering: ["Engineering", "Computer Engineering", "Electrical Engineering", "Mechanical Engineering", "Civil Engineering"],
  stem: ["Biology", "Chemistry", "Computer Science", "Mathematics", "Physics", "Engineering", "Computer Engineering", "Electrical Engineering", "Mechanical Engineering", "Civil Engineering", "Data Science", "Information Technology", "Cybersecurity", "Environmental Science"],
  physical_science: ["Physics", "Chemistry", "Environmental Science", "Mathematics"],
  physics: ["Physics"],
  chemistry: ["Chemistry"],
  mathematics: ["Mathematics", "Data Science"],
  biology: ["Biology", "Pre-Medicine", "Environmental Science"],
  health: ["Pre-Medicine", "Nursing", "Public Health", "Health Sciences", "Kinesiology", "Nutrition", "Biology"],
  environmental: ["Environmental Science", "Biology", "Chemistry", "Urban Studies"],
  agriculture: ["Biology", "Environmental Science"],
  psychology: ["Psychology"],
  social_science: ["Psychology", "Sociology", "Political Science", "Criminal Justice", "Social Work", "Anthropology", "International Relations", "Economics", "Urban Studies"],
  public_policy: ["Political Science", "International Relations", "Urban Studies", "Public Health", "Economics"],
  criminal_justice: ["Criminal Justice"],
  anthropology: ["Anthropology"],
  humanities: ["English", "History", "Philosophy", "Religious Studies", "African American Studies", "Women's Studies", "Spanish", "French"],
  arts: ["Art", "Music", "Theater", "Film Studies"],
  communications: ["Communications", "Journalism", "Mass Media Arts", "Public Relations"],
  education: ["Education", "Early Childhood Education", "Elementary Education", "Secondary Education", "Special Education"],
  counseling: ["Social Work"],
  transportation: ["Civil Engineering", "Engineering", "Urban Studies"],
  manufacturing: ["Engineering", "Mechanical Engineering", "Electrical Engineering", "Computer Engineering"],
};

export const FIELD_FAMILIES = Object.keys(FAMILIES);

const norm = (s: string) => s.trim().toLowerCase();
const FAMILIES_BY_MAJOR = new Map<string, Set<string>>();
for (const [fam, majors] of Object.entries(FAMILIES)) {
  for (const m of majors) {
    const k = norm(m);
    if (!FAMILIES_BY_MAJOR.has(k)) FAMILIES_BY_MAJOR.set(k, new Set());
    FAMILIES_BY_MAJOR.get(k)!.add(fam);
  }
}

// Sign-up offered "Pre-Med" until Dec 2026, so saved profiles still use it.
FAMILIES_BY_MAJOR.set(norm("Pre-Med"), FAMILIES_BY_MAJOR.get(norm("Pre-Medicine"))!);

export function familiesForMajor(major: string | null | undefined): Set<string> {
  return (major && FAMILIES_BY_MAJOR.get(norm(major))) || new Set();
}

/** Academic year rolls over July 1: Nov 2026 and Mar 2027 both belong to the year ending 2027. */
export function academicYearEnd(now: Date = new Date()): number {
  return now.getUTCMonth() >= 6 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
}

export function classYearFor(graduationYear: number, now: Date = new Date()): ClassYear {
  const diff = graduationYear - academicYearEnd(now);
  if (diff <= 0) return "senior";
  if (diff === 1) return "junior";
  if (diff === 2) return "sophomore";
  return "freshman";
}

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Keep the second decimal when it matters: 3.25 stays 3.25, not 3.3. */
function fmtGpa(n: number): string {
  const two = n.toFixed(2);
  return two.endsWith("0") ? n.toFixed(1) : two;
}

function parseYears(v: string | string[] | null | undefined): ClassYear[] {
  const raw = Array.isArray(v) ? v : (v ?? "").split(",");
  const years = raw.map((s) => String(s).trim().toLowerCase()).filter((s): s is ClassYear => (ALL_YEARS as string[]).includes(s));
  return Array.from(new Set(years));
}

export function checkEligibility(
  student: StudentLike,
  rules: RulesLike | null | undefined,
  scholarship: ScholarshipLike = {},
  now: Date = new Date(),
): EligibilityResult {
  const pass: string[] = [];
  const fail: string[] = [];
  const labels: string[] = [];
  let mayQualify = false;
  let score = 70;
  // No eligibility_rules row means the pipeline never verified this one — don't show it.
  if (!rules) return { eligible: false, mayQualify: false, labels, score: 0, pass, fail: ["No eligibility data"] };

  // School
  const schools = rules.eligible_schools ?? [];
  if (schools.length > 0) {
    if (!student.school || !schools.includes(student.school)) fail.push("School not eligible");
    else { pass.push("Your school is eligible"); score += 10; }
  }

  // Gender
  const g = (rules.gender ?? "any") as Gender;
  if (g === "female" || g === "male") {
    const sg = student.school ? SCHOOL_GENDER[student.school] : undefined;
    if (sg && sg !== g) fail.push(g === "female" ? "Women only" : "Men only");
    else if (sg === g) { pass.push(g === "female" ? "Open to women" : "Open to men"); score += 10; }
    else labels.push(g === "female" ? "Women only" : "Men only");
  }

  // Graduation-year range
  const gy = student.graduation_year ?? null;
  if (gy !== null) {
    if ((rules.graduation_year_min && gy < rules.graduation_year_min) || (rules.graduation_year_max && gy > rules.graduation_year_max)) {
      fail.push(`Graduation year ${gy} is outside the eligible range`);
    }
  }

  // Class year (stored on the scholarship)
  const cy = gy !== null ? classYearFor(gy, now) : null;
  const years = parseYears(scholarship.allowed_class_years);
  if (years.length > 0 && years.length < ALL_YEARS.length && cy) {
    if (!years.includes(cy)) fail.push(`Open to ${years.join(", ")} only`);
    else { pass.push(`Open to ${cy}s`); score += 10; }
  }

  // Awards requiring current grad/professional enrollment never match
  // AUC undergrads. Hard exclude, not may-qualify: no AUC student in the
  // product's audience can apply today.
  if (rules.enrollment_level === "grad_enrolled" || rules.enrollment_level === "professional") {
    fail.push("For students already in graduate school");
  }

  // Grad-school funding: seniors only
  if (rules.enrollment_level === "grad_bound") {
    if (cy && cy !== "senior") fail.push("For seniors heading to grad school");
    else labels.push("For grad school");
  }

  // GPA — the stricter of the two places a minimum can live
  const gpa = num(student.gpa);
  const minCandidates = [num(rules.min_gpa), num(scholarship.min_gpa)].filter((n): n is number => n !== null);
  const minGpa = minCandidates.length ? Math.max(...minCandidates) : null;
  const maxGpa = num(rules.max_gpa);
  if (gpa !== null && (minGpa !== null || maxGpa !== null)) {
    if (minGpa !== null && gpa < minGpa) fail.push(`Requires ${fmtGpa(minGpa)} GPA`);
    else if (maxGpa !== null && gpa > maxGpa) fail.push(`GPA above ${fmtGpa(maxGpa)} limit`);
    else { if (minGpa !== null) pass.push(`GPA ${fmtGpa(gpa)} meets ${fmtGpa(minGpa)} minimum`); score += 10; }
  }

  // Exact major list (legacy) and field-of-study families
  const majors = (rules.eligible_majors ?? []).map(norm);
  const fields = (rules.fields ?? []).filter((f) => f && f !== "any");
  if (majors.length > 0 || fields.length > 0) {
    const fams = familiesForMajor(student.major);
    const hit = (student.major && majors.includes(norm(student.major))) || fields.some((f) => fams.has(f));
    if (!hit) fail.push("Field of study not eligible");
    else { pass.push(`${student.major} fits this award`); score += 10; }
  }

  // Identity criteria
  for (const id of rules.identity ?? []) {
    if (AUC_IDENTITIES.has(id)) continue;
    mayQualify = true;
  }
  if (mayQualify) labels.push("Check eligibility");

  if (rules.requires_nomination) labels.push("Needs campus nomination");

  if (pass.length === 0) pass.push("Open to all AUC students");
  return { eligible: fail.length === 0, mayQualify, labels, score: Math.min(score, 100), pass, fail };
}

/** Counts toward a student's matches and $ total (eligible and nothing left to check). */
export function isEligible(student: StudentLike, rules: RulesLike | null | undefined, scholarship: ScholarshipLike = {}, now: Date = new Date()): boolean {
  const r = checkEligibility(student, rules, scholarship, now);
  return r.eligible && !r.mayQualify;
}
