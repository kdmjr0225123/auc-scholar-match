// Pure pipeline-hygiene helpers shared by scholarship-audit and
// scholarship-quality-check. No Deno/Supabase imports so node:test can cover
// them (tests/pipeline-gates.test.ts).

export const AUC_SCHOOLS = ["morehouse", "spelman", "clark_atlanta", "morris_brown"];

/** Canonical identity of a scholarship for dedupe: name + provider, case/space-insensitive. */
export function normalizeScholarshipKey(name: string | null | undefined, provider: string | null | undefined): string {
  const norm = (v: string | null | undefined) => (v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  return `${norm(name)}|${norm(provider)}`;
}

export function isDuplicateScholarship(
  candidate: { name?: string | null; provider?: string | null },
  existing: { name?: string | null; provider?: string | null }[],
): boolean {
  const key = normalizeScholarshipKey(candidate.name, candidate.provider);
  if (key === "|") return false;
  return existing.some((row) => normalizeScholarshipKey(row.name, row.provider) === key);
}

export interface CoverageProfile {
  school?: string | null;
  major?: string | null;
  gpa?: number | string | null;
}

export type CoverageResult = { pass: boolean; reason: string };

/**
 * "Could an AUC undergrad match this?" — checked against real enrolled
 * profiles, then the synthetic canary profiles, then plausibility: a niche
 * award (rare major, 3.9 GPA floor, one AUC school) must not hold forever
 * just because no current tester matches it. It only fails when no AUC
 * undergrad could ever match (schools exclude the AUC, or GPA floor > 4.0).
 */
export function testCoverage(
  eligibleSchools: string[],
  eligibleMajors: string[],
  minGpa: number | null,
  realProfiles: CoverageProfile[],
  syntheticProfiles: CoverageProfile[] = [],
): CoverageResult {
  const matches = (s: CoverageProfile) => {
    if (eligibleSchools.length > 0 && !eligibleSchools.includes(s.school as string)) return false;
    if (eligibleMajors.length > 0 && !eligibleMajors.includes(s.major as string)) return false;
    if (minGpa && Number(s.gpa ?? 0) < minGpa) return false;
    return true;
  };
  if (realProfiles.some(matches)) return { pass: true, reason: "Matches at least one enrolled student" };
  if (syntheticProfiles.some(matches)) return { pass: true, reason: "Matches a synthetic coverage profile" };
  const schoolPossible = eligibleSchools.length === 0 || eligibleSchools.some((s) => AUC_SCHOOLS.includes(s));
  const gpaPossible = !minGpa || minGpa <= 4.0;
  if (schoolPossible && gpaPossible) {
    return { pass: true, reason: "No current student matches, but a plausible AUC undergrad could (synthetic coverage)" };
  }
  return { pass: false, reason: "No AUC undergrad could match (school/GPA restrictions exclude the AUC)" };
}

export type QualityFailure = { reason: string; hard: boolean };

/**
 * Quality-check verdict. Hard failures soft-deactivate (quarantine) a row;
 * soft failures (missing deadline, bare CAPTCHA markers, network timeouts)
 * are logged but never take a live row down. Nothing is ever hard-deleted.
 */
export function qualityVerdict(failures: QualityFailure[]): "pass" | "quarantine" | "keep" {
  if (failures.length === 0) return "pass";
  return failures.some((f) => f.hard) ? "quarantine" : "keep";
}

/** Past-deadline test for live rows: a date-only deadline is live through its day. */
export function deadlinePassed(deadline: string | null | undefined, now: Date = new Date()): boolean {
  if (!deadline) return false;
  const d = new Date(deadline);
  if (isNaN(d.getTime())) return false;
  return now.getTime() > d.getTime() + 86_400_000;
}
