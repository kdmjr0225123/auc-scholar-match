// Effort = how much work stands between the student and a submitted
// application, from pipeline-classified signals only. Lower = easier.
// Unknown apply_type scores as medium, never as easy: absence of data
// must not manufacture a "quick win".
//
// Display-only. This must never feed eligibility, the digest, or
// reminders. Deadline is deliberately not in the score — urgency and
// effort are different axes; deadline gets its own sort mode below.
//
// There is no essay-required field yet, so nothing here may claim
// "no essay". An essay mention in the description only demotes a card
// out of quick (one-way heuristic: false positives cost a badge, false
// negatives cost trust); it never promotes.

export interface EffortInput {
  apply_type?: string | null;
  deadline?: string | null;
  description?: string | null;
  eligibilityRules?: { requires_nomination?: boolean | null } | null;
  labels?: string[];
  mayQualify?: boolean;
  matchPercentage?: number;
  award_amount?: number | null;
}

export type EffortTier = 'quick' | 'standard' | 'involved';

const ESSAY_MENTION = /\bessay\b|\bpersonal statement\b|\bwriting sample\b/i;

function needsNomination(s: EffortInput): boolean {
  return Boolean(s.eligibilityRules?.requires_nomination)
    || (s.labels ?? []).some((l) => /nomination/i.test(l));
}

export function effortScore(s: EffortInput): number {
  let score = 2;                                   // unknown baseline
  if (s.apply_type === 'direct_form') score = 0;   // straight to sponsor form
  if (s.apply_type === 'account_required') score = 3;
  if (needsNomination(s)) score += 4;
  return score;
}

export function effortTier(s: EffortInput): EffortTier {
  const score = effortScore(s);
  if (score === 0) return 'quick';
  if (score >= 3) return 'involved';
  return 'standard';
}

export function isQuickWin(s: EffortInput): boolean {
  // Confirmed matches only. A may-qualify scholarship is never a quick
  // win: "finish this first" must not point at money the student may
  // not be eligible for.
  return !s.mayQualify
    && effortTier(s) === 'quick'
    && !ESSAY_MENTION.test(s.description ?? '');
}

export type SortMode = 'fit' | 'quick' | 'deadline';

const amountDesc = (a: EffortInput, b: EffortInput): number =>
  Number(b.award_amount ?? 0) - Number(a.award_amount ?? 0);

const matchDesc = (a: EffortInput, b: EffortInput): number =>
  (b.matchPercentage ?? 0) - (a.matchPercentage ?? 0);

/** Soonest deadline first, nulls last (deadlines are YYYY-MM-DD). */
export function compareDeadlineAsc(a: EffortInput, b: EffortInput): number {
  if (!a.deadline && !b.deadline) return 0;
  if (!a.deadline) return 1;
  if (!b.deadline) return -1;
  return a.deadline < b.deadline ? -1 : a.deadline > b.deadline ? 1 : 0;
}

/** Current default order, unchanged: fit, then deadline, then amount. */
export function compareBestFit(a: EffortInput, b: EffortInput): number {
  return matchDesc(a, b) || compareDeadlineAsc(a, b) || amountDesc(a, b);
}

export function compareQuickWins(a: EffortInput, b: EffortInput): number {
  return effortScore(a) - effortScore(b) || matchDesc(a, b) || amountDesc(a, b);
}

export function compareDeadline(a: EffortInput, b: EffortInput): number {
  return compareDeadlineAsc(a, b) || matchDesc(a, b);
}

export function sortMatches<T extends EffortInput>(matches: T[], mode: SortMode): T[] {
  const cmp = mode === 'quick' ? compareQuickWins
    : mode === 'deadline' ? compareDeadline
    : compareBestFit;
  return [...matches].sort(cmp);
}

/** "Start here" strip selection: quick wins only, soonest deadline
 *  first, capped. Empty when none qualify — the strip stays hidden
 *  rather than relaxing the definition to fill it. */
export function selectQuickWins<T extends EffortInput>(matches: T[], limit = 3): T[] {
  return matches
    .filter(isQuickWin)
    .sort((a, b) => compareDeadlineAsc(a, b) || amountDesc(a, b))
    .slice(0, limit);
}
