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

/**
 * Statuses that say "not for bots" or "try later", not "this page is gone".
 * Sponsors like AIAA and Goldwater return 401/403 to the audit while the page
 * works in a browser, so these must never take a live award down.
 */
export function isInconclusiveStatus(status: number): boolean {
  return status === 401 || status === 403 || status === 408 || status === 429 || status >= 500;
}

/**
 * Runs a link check, and runs it once more after waitMs if the first answer was
 * "gone". The second answer stands: a page that is really gone still fails, a
 * sponsor site that hiccuped once does not cost students an open award.
 */
export async function confirmGone<T extends { gone?: boolean }>(
  check: () => Promise<T>,
  waitMs: number,
): Promise<T> {
  const first = await check();
  if (!first.gone) return first;
  await new Promise((r) => setTimeout(r, waitMs));
  return await check();
}

type LinkCheck = { pass: boolean; reason: string };

/**
 * link_status for a live row being taken down. Only values allowed by
 * scholarships_link_status_check: any other value makes the whole update fail
 * and leaves the row live. A malware hit is recorded in quarantine_reason.
 */
export function failedLinkStatus(link: { url_resolves: LinkCheck; no_malware: LinkCheck }): "ok" | "broken" {
  const malware = !link.no_malware.pass && !link.no_malware.reason.startsWith("Skipped");
  return malware || !link.url_resolves.pass ? "broken" : "ok";
}

/**
 * Runs fn over items, at most `limit` at a time, starting nothing new once
 * hasTime() is false. Each slot takes the next item as soon as it is free, so
 * one slow item (an AI call waiting on a rate limit) can't hold up the rest.
 * Returns the finished results in input order.
 */
export async function takeWithinBudget<T, R>(
  items: T[],
  limit: number,
  hasTime: () => boolean,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length && hasTime()) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Past-deadline rows first, then never-checked, then longest since the last check. */
export function byAuditPriority(checkedField: string, now: Date = new Date()) {
  const rank = (row: Record<string, unknown>) => deadlinePassed(row.deadline as string | null, now) ? 0 : 1;
  const checked = (row: Record<string, unknown>) => {
    const t = new Date((row[checkedField] as string | null) ?? 0).getTime();
    return Number.isNaN(t) ? 0 : t;
  };
  return (a: Record<string, unknown>, b: Record<string, unknown>) => rank(a) - rank(b) || checked(a) - checked(b);
}

/** True once a held row has sat through maxAudits completed audits since it was staged. */
export function holdExpired(createdAt: string | null | undefined, completedAudits: string[], maxAudits: number): boolean {
  const created = createdAt ? new Date(createdAt).getTime() : NaN;
  if (Number.isNaN(created)) return false;
  return completedAudits.filter((t) => new Date(t).getTime() > created).length >= maxAudits;
}

/** Hold reason for a real award whose application window has not started. */
export const NOT_OPEN_HOLD = "page suggests applications are not open";

/**
 * True when a held row is only waiting for applications to open and has a
 * deadline still ahead. Such a row must not expire: the inventory monitor skips
 * anything already in staging, so an expired row never comes back. It stays
 * held, never published, and the deadline check rejects it once time runs out.
 */
export function waitingToOpen(
  deadline: string | null | undefined,
  criteria: Record<string, { pass: boolean; reason: string }>,
  now: Date = new Date(),
): boolean {
  if (!deadline || !(new Date(deadline).getTime() > now.getTime())) return false;
  const failing = Object.values(criteria).filter((c) => !c.pass && !c.reason.startsWith("Skipped"));
  return failing.length === 1 && failing[0].reason.startsWith(`AI run-through flagged for review: ${NOT_OPEN_HOLD}.`);
}
